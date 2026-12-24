import { describe, expect, it, vi } from "vitest";

vi.mock("./repo", () => ({}));

import { jobPage, logoFromPage, planLogos, publicAddress, showsOnWhite, type LogoRow } from "./logo-finder";

const PAGE = "https://jobs.example.com/a/1";
const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;

describe("logoFromPage", () => {
  it("reads the employer's logo from the job data, as text or as an object", () => {
    expect(logoFromPage(ld({ "@type": "JobPosting", hiringOrganization: { logo: "https://cdn.example.com/a.png" } }), PAGE, "Acme")).toBe("https://cdn.example.com/a.png");
    expect(logoFromPage(ld({ "@graph": [{ "@type": "WebSite" }, { "@type": ["JobPosting"], hiringOrganization: { logo: { url: "/logo/a.png" } } }] }), PAGE, "Acme")).toBe("https://jobs.example.com/logo/a.png");
  });
  it("reads an image that is labelled with the company, and no other", () => {
    const html = `<img alt="Job Site logo" src="/site.png"><img alt="Other Corp" src="/other.png"><img class="lazy" alt="Visa" data-delayed-url="https://media.example.com/visa.png">`;
    expect(logoFromPage(html, PAGE, "Visa")).toBe("https://media.example.com/visa.png");
    expect(logoFromPage(html, PAGE, "Third")).toBeNull();
    expect(logoFromPage(`<img alt="Palantir Technologies logo" src="/p.png">`, PAGE, "Palantir")).toBe("https://jobs.example.com/p.png");
    expect(logoFromPage(`<img alt="Seagate logo" src="/s.png">`, PAGE, "Sea")).toBeNull();
  });
  it("survives broken job data and ignores the logo of the website itself", () => {
    expect(logoFromPage(`<script type="application/ld+json">{oops</script>${ld({ "@type": "Organization", logo: "https://site.example/logo.png" })}`, PAGE, "Acme")).toBeNull();
  });
  it("takes the icon of the company's own website, and never that of a job site", () => {
    const html = `<link rel="icon" href="/favicon.ico"><link rel="apple-touch-icon" href="/touch.png">`;
    expect(logoFromPage(html, "https://careers.softwire.com/apply", "Softwire")).toBe("https://careers.softwire.com/touch.png");
    expect(logoFromPage(html, "https://www.acmeworks.co.id/karier", "PT Acmeworks Indonesia")).toBe("https://www.acmeworks.co.id/touch.png");
    expect(logoFromPage(html, "https://jobs.lever.co/softwire", "Softwire")).toBeNull();
  });
  it("never gives a picture to a hidden employer", () => {
    expect(logoFromPage(`<img alt="Confidential logo" src="/x.png">`, PAGE, "Confidential")).toBeNull();
  });
});

describe("publicAddress", () => {
  const to = (...address: string[]) => async () => address.map((a) => ({ address: a, family: a.includes(":") ? 6 : 4 }));
  it("allows a public https page only", async () => {
    expect(await publicAddress(PAGE, to("93.184.216.34"))).toEqual({ address: "93.184.216.34", family: 4 });
    for (const bad of ["http://jobs.example.com", "https://127.0.0.1/x", "https://[::1]/x", "https://localhost/x", "https://jobs.example.com:8443/", "https://u:p@jobs.example.com/", "file:///etc/passwd", "nope"]) expect(await publicAddress(bad, to("93.184.216.34"))).toBeNull();
  });
  it("refuses a public name that points to the own network", async () => {
    for (const ip of ["10.0.0.5", "192.168.1.1", "172.20.0.1", "169.254.169.254", "127.0.0.1", "::1", "fd00::1", "::ffff:10.0.0.1"]) expect(await publicAddress(PAGE, to(ip))).toBeNull();
  });
  it("is not fooled by another way to write a private address", async () => {
    for (const host of ["[::ffff:127.0.0.1]", "[::ffff:a9fe:a9fe]", "[::7f00:1]", "[64:ff9b::7f00:1]", "[2002:7f00:1::]", "[2001::1]", "[fe80::1]", "[ff02::1]", "2130706433", "0x7f.1", "127.1", "0177.0.0.1"]) expect(await publicAddress(`https://${host}/x`, to("127.0.0.1")), host).toBeNull();
    for (const ip of ["::ffff:7f00:1", "0:0:0:0:0:ffff:a00:1", "64:ff9b::a00:1", "2002:a00:1::", "198.18.0.1", "192.0.0.1", "100.64.0.1"]) expect(await publicAddress(PAGE, to(ip)), ip).toBeNull();
    expect(await publicAddress(PAGE, to("2606:4700::6812:1"))).toEqual({ address: "2606:4700::6812:1", family: 6 });
  });
  it("picks the public address when a VPN adds its own", async () => {
    expect(await publicAddress(PAGE, to("fd00:aa::1", "104.18.37.130"))).toEqual({ address: "104.18.37.130", family: 4 });
  });
});

describe("planLogos", () => {
  const row = (p: Partial<LogoRow>): LogoRow => ({ id: 1, source: "manual", external_id: "x", url: PAGE, company: "Acme", company_logo: null, stage: "new", ...p });
  it("takes the logo of another job of the same company on the same site", () => {
    const plan = planLogos([row({ id: 2, company: "PT. Acme" }), row({ id: 1, company_logo: "https://a.co/l.png" })]);
    expect(plan).toEqual({ borrow: [{ ids: [2], logo: "https://a.co/l.png" }], find: [] });
  });
  it("never takes it from another site: that can be another company with the same name", () => {
    const plan = planLogos([row({ id: 2, url: "https://other.example.org/x" }), row({ id: 1, company_logo: "https://a.co/l.png" })]);
    expect(plan.borrow).toEqual([]);
    expect(plan.find.map((f) => f.ids)).toEqual([[2]]);
  });
  it("looks for sent applications first, and not for skipped or hidden ones", () => {
    const plan = planLogos([row({ id: 1, company: "New Co" }), row({ id: 2, company: "Sent Co", stage: "applied" }), row({ id: 3, company: "Gone Co", stage: "skipped" }), row({ id: 4, company: "Private Advertiser" })]);
    expect(plan.find.map((f) => f.ids)).toEqual([[2], [1]]);
  });
});

describe("jobPage", () => {
  it("uses LinkedIn's page without a login", () => {
    expect(jobPage({ source: "linkedin", external_id: "4312345678", url: "https://www.linkedin.com/jobs/view/4312345678" })).toMatch(/jobs-guest\/jobs\/api\/jobPosting\/4312345678$/);
    expect(jobPage({ source: "manual", external_id: "m", url: "https://id.linkedin.com/jobs/view/dev-at-acme-4312345678?x=1" })).toMatch(/jobPosting\/4312345678$/);
    expect(jobPage({ source: "manual", external_id: "m", url: "" })).toBeNull();
    expect(jobPage({ source: "email", external_id: "m", url: "https://mail.google.com/mail/u/0/#inbox/x" })).toBeNull();
  });
});

describe("showsOnWhite", () => {
  const svg = (color: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><circle cx="40" cy="40" r="30" fill="${color}"/></svg>`);
  it("refuses a white logo and a file that is no picture", async () => {
    expect(await showsOnWhite(svg("#e95420"))).toBe(true);
    expect(await showsOnWhite(svg("#ffffff"))).toBe(false);
    expect(await showsOnWhite(Buffer.from("<html>Not found</html>"))).toBe(false);
  });
});
