import { describe, expect, it } from "vitest";
import { extraSourcesSchema } from "../config";
import { agentReachQueries, checkSearchPages, isThreadsJobPost, mapGlintsCard, mapJobStreetCard, parseExaText, threadsPostedAt, threadsQueries, mapJobStreet, mapKalibrr, mapThreads, mapWeb, parseCliJson, parseGlintsMarkdown, splitTitle } from "./sources";

const GLINTS_MD = `# Backend Engineer Job Vacancy

Last Updated

## [Java Backend Engineer](https://glints.com/id/en/opportunities/jobs/java-backend-engineer/d6756505-1db0-443e-9ac0-dd183d2a99f5?utm_referrer=explore)

Rp 12-18Mio

Premium Employer

Contract

3–5 years

![PT Leap Digital Indonesia](https://images.glints.com/logo.png)

[PT Leap Digital Indonesia](https://glints.com/id/en/companies/pt-leap-digital-indonesia/e1240250-f1ea-43b1-981f-2a335fb99d4b)

[Tangerang](https://glints.com/id/en/job-location/indonesia/banten/tangerang), [Banten](https://glints.com/id/en/job-location/indonesia/banten)

## [Golang Developer](https://glints.com/id/en/opportunities/jobs/golang-developer/f8a490b0-7c1f-4409-9667-f7cd127eceec?x=1)

Remote/WFH

Full-Time

Fresh Graduate

[PT Remote Co](https://glints.com/id/en/companies/pt-remote-co/aaaaaaaa-1111-2222-3333-444444444444)

[Denpasar](https://glints.com/id/en/job-location/indonesia/bali/denpasar)
`;

describe("parseGlintsMarkdown", () => {
  const jobs = parseGlintsMarkdown(GLINTS_MD, "Glints: backend");
  it("reads each job block", () => {
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      source: "glints",
      external_id: "d6756505-1db0-443e-9ac0-dd183d2a99f5",
      url: "https://glints.com/id/en/opportunities/jobs/java-backend-engineer/d6756505-1db0-443e-9ac0-dd183d2a99f5",
      title: "Java Backend Engineer",
      company: "PT Leap Digital Indonesia",
      location: "Tangerang, Banten",
      employment_type: "Contract",
      salary: "Rp 12-18 jt",
      company_logo: "https://images.glints.com/logo.png",
    });
    expect(jobs[0].tags).toContain("3–5 years");
    expect(jobs[0].tags).not.toContain("Premium Employer");
  });
  it("marks remote jobs", () => {
    expect(jobs[1].location).toBe("Remote · Denpasar");
    expect(jobs[1].salary).toBeNull();
  });
});

describe("mapKalibrr", () => {
  const base = {
    id: 269842,
    name: "Junior Backend Engineer",
    slug: "junior-backend-engineer",
    company: { code: "astro", name: "Astro", logo_small: "https://x/logo.png" },
    company_name: "Astro Technologies",
    google_location: { address_components: { city: "West Jakarta", region: "DKI Jakarta", country: "Indonesia" } },
    is_work_from_home: false,
    is_hybrid: true,
    tenure: "Full time",
    description: "<p>Build APIs</p>",
    qualifications: "<ul><li>Go</li></ul>",
    activation_date: "2026-11-14T09:10:18.846053+00:00",
    salary_shown: true,
    base_salary: 8000000,
    maximum_salary: 12000000,
    salary_currency: "IDR",
    salary_interval: "monthly",
    is_open_to_fresh_grads: true,
  };
  it("maps fields", () => {
    expect(mapKalibrr(base, "q")).toMatchObject({
      external_id: "269842",
      url: "https://www.kalibrr.com/c/astro/jobs/269842/junior-backend-engineer",
      company: "Astro Technologies",
      location: "West Jakarta, DKI Jakarta (hybrid)",
      salary: "IDR 8,000,000–12,000,000/mo",
      posted_at: "2026-11-14T09:10:18.846Z",
      tags: ["fresh graduate"],
    });
    expect(mapKalibrr(base, "q")?.description_text).toContain("Go");
  });
  it("drops jobs outside Indonesia", () => {
    expect(mapKalibrr({ ...base, google_location: { address_components: { country: "Philippines" } } }, "q")).toBeNull();
  });
});

describe("mapJobStreet", () => {
  it("maps a search result", () => {
    const job = mapJobStreet(
      {
        id: "95920176",
        title: "Backend Engineer",
        companyName: "Bank Co",
        listingDate: "2026-11-16T07:36:38Z",
        salaryLabel: "Rp 10.000.000 – Rp 15.000.000 per month",
        teaser: "Design APIs",
        bulletPoints: ["Hybrid", "BPJS"],
        workTypes: ["Full time"],
        workArrangements: { data: [{ id: "3", label: { text: "Remote" } }] },
        locations: [{ label: "Tangerang, Banten" }],
      },
      "q",
    );
    expect(job).toMatchObject({
      url: "https://id.jobstreet.com/job/95920176",
      location: "Remote · Tangerang, Banten",
      employment_type: "Full time",
      salary: "Rp 10.000.000 – Rp 15.000.000 per month",
      posted_at: "2026-11-16T07:36:38.000Z",
    });
    expect(job?.description_text).toBe("Design APIs\n• Hybrid\n• BPJS");
  });
});

describe("web results", () => {
  it("splits title and company", () => {
    expect(splitTitle("Junior Backend Engineer — PT Neural Technologies (Official) | JobLens", "https://joblens.id/x")).toEqual({
      title: "Junior Backend Engineer",
      company: "PT Neural Technologies (Official)",
    });
    expect(splitTitle("Platform Engineer at Xendit", "https://a.com")).toEqual({ title: "Platform Engineer", company: "Xendit" });
    expect(splitTitle("Social Discovery Group is hiring a Senior Frontend", "https://a.com")).toEqual({ title: "Senior Frontend", company: "Social Discovery Group" });
    expect(splitTitle("Hiring now", "https://www.mineral.co.id/x")).toEqual({ title: "Hiring now", company: "mineral.co.id" });
    expect(splitTitle("Dapatkan pekerjaan dari seluruh dunia : Karirhub - Backend Software Engineer", "https://karirhub.kemnaker.go.id/x").title).toBe("Backend Software Engineer");
    expect(splitTitle("GoTo Group - Product Manager - Merchant", "https://a.com")).toEqual({ title: "Product Manager", company: "GoTo Group - Merchant" });
    expect(splitTitle("Backend Developer @ BJAK", "https://jobs.ashbyhq.com/x")).toEqual({ title: "Backend Developer", company: "BJAK" });
    expect(splitTitle("Dapatkan pekerjaan dari seluruh dunia : Karirhub | Backend Software Engineer", "https://karirhub.kemnaker.go.id/x")).toEqual({
      title: "Backend Software Engineer",
      company: "karirhub.kemnaker.go.id",
    });
  });
  it("maps Threads posts and skips other hosts", () => {
    const t = mapThreads({ url: "https://www.threads.com/@infolokerit_/post/DfyVt1XD6AG/full-onsite-yaa-kak/", title: "full onsite yaa kak", description: "iOS Developer" }, "q");
    expect(t).toMatchObject({ source: "threads", external_id: "DfyVt1XD6AG", company: "@infolokerit_", url: "https://www.threads.com/@infolokerit_/post/DfyVt1XD6AG/full-onsite-yaa-kak" });
    expect(mapThreads({ url: "https://www.google.com/goto?url=x", title: "x", description: "" }, "q")).toBeNull();
  });
  it("skips pages that name no role", () => {
    expect(mapWeb({ url: "https://boards.greenhouse.io/cloudflare", title: "Cloudflare Careers", description: "" }, "firecrawl", "q")).toBeNull();
    expect(mapWeb({ url: "https://salt.id/careers", title: "Career Page", description: "" }, "agentreach", "q")).toBeNull();
  });
  it("skips hosts that have their own source", () => {
    expect(mapWeb({ url: "https://id.linkedin.com/jobs/view/1", title: "x", description: "" }, "agentreach", "q")).toBeNull();
    expect(mapWeb({ url: "https://mineral.co.id/hiring/junior?ref=1", title: "Junior Backend Programmer — Mineral Studio", description: "PHP" }, "agentreach", "q")).toMatchObject({
      external_id: "https://mineral.co.id/hiring/junior",
      company: "Mineral Studio",
    });
  });
});

describe("helpers", () => {
  it("parses JSON after a status line", () => {
    expect(parseCliJson('Scrape ID: 1\n{"a":{"b":1}}\n')).toEqual({ a: { b: 1 } });
  });
  it("builds agent-reach queries from keywords unless set", () => {
    const cfg = extraSourcesSchema.parse({});
    expect(agentReachQueries(cfg, ["iOS Developer"], 2026)).toEqual(["iOS Developer job opening Indonesia 2026"]);
    expect(agentReachQueries({ ...cfg, agentReach: { ...cfg.agentReach, queries: ["x"] } }, ["iOS"], 2026)).toEqual(["x"]);
  });
});

describe("mapGlintsCard", () => {
  it("maps a card read from the rendered page", () => {
    const job = mapGlintsCard(
      {
        href: "https://glints.com/id/en/opportunities/jobs/golang-developer/f8a490b0-7c1f-4409-9667-f7cd127eceec?utm=x",
        title: "Golang Developer",
        company: "PT Remote Co",
        places: ["Denpasar", "Bali"],
        logo: "https://x/logo.png",
        lines: ["Golang Developer", "Rp 8-12Mio", "Premium Employer", "Remote/WFH", "Full-Time", "1–3 years", "PT Remote Co", "Denpasar", "Bali", "Updated 3 hours ago"],
      },
      "Glints: golang",
      new Date("2026-11-20T12:00:00Z"),
    );
    expect(job).toMatchObject({
      external_id: "f8a490b0-7c1f-4409-9667-f7cd127eceec",
      url: "https://glints.com/id/en/opportunities/jobs/golang-developer/f8a490b0-7c1f-4409-9667-f7cd127eceec",
      company: "PT Remote Co",
      location: "Remote · Denpasar, Bali",
      salary: "Rp 8-12 jt",
      employment_type: "Full-Time",
    });
    expect(job?.posted_at?.slice(0, 10)).toBe("2026-11-20");
    expect(job?.tags).toEqual(["Remote/WFH", "Full-Time", "1–3 years"]);
  });
});

describe("parseExaText", () => {
  const text = `Title: 🚨HIRING REMOTE
💼Backend Engineer Typescript
📍Remote
URL: https://www.threads.com/@applyajaduluu/post/DarHc9OD91L/hiring-remote
Published: N/A
Author: N/A
Highlights:
🚨HIRING REMOTE 💼Backend Engineer Typescript 📍Remote

# Thread

---

Title: Backend Engineer at Acme
URL: https://acme.dev/jobs/backend
Published: 2026-11-10T00:00:00.000Z
Author: N/A
Highlights:
Join our backend team.`;

  it("keeps multi-line titles and their URLs", () => {
    const r = parseExaText(text);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ url: "https://www.threads.com/@applyajaduluu/post/DarHc9OD91L/hiring-remote", published: null });
    expect(r[0].title).toBe("🚨HIRING REMOTE\n💼Backend Engineer Typescript\n📍Remote");
    expect(r[0].text).toContain("Backend Engineer Typescript");
    expect(r[1]).toMatchObject({ title: "Backend Engineer at Acme", url: "https://acme.dev/jobs/backend", text: "Join our backend team." });
    expect(r[1].published).toMatch(/^2026-11-10/);
  });
});

describe("threadsPostedAt", () => {
  it("reads the post time from the shortcode", () => {
    expect(threadsPostedAt("DarHc9OD91L")).toMatch(/^2026-07-12T01:03:24/);
    expect(threadsPostedAt("DUPgvNbk7ef")).toMatch(/^2026-02-02T04:37:15/);
  });
  it("returns null for codes that are not post IDs", () => {
    expect(threadsPostedAt("abc")).toBeNull();
    expect(threadsPostedAt("bad!code")).toBeNull();
  });
});

describe("threadsQueries", () => {
  it("searches Indonesian job wording per keyword", () => {
    expect(threadsQueries(["Backend Developer"], new Date("2026-11-20T00:00:00Z"))).toEqual([
      "site:threads.com lowongan kerja IT",
      "site:threads.com loker IT programmer",
      "site:threads.com lowongan Backend Developer",
      "threads.com hiring Backend Developer Indonesia November 2026",
      "we are hiring Backend Developer remote Indonesia threads 2026",
    ]);
  });
});

describe("isThreadsJobPost", () => {
  it("reads the role from the title too, and knows other ways to say that a company hires", () => {
    expect(isThreadsJobPost({ title: "Fullstack Programmer", company: "Acme", description_text: "Lowongan. Kirim CV ke hr@example.com" })).toBeNull();
    expect(isThreadsJobPost({ company: "@x", description_text: "PT Contoh is looking for talented individuals for these positions: Golang Developer" })).toBeNull();
    expect(isThreadsJobPost({ company: "@x", description_text: "Kami membuka kesempatan bagi profesional IT: iOS Developer" })).toBeNull();
  });

  const post = (company: string, description_text: string) => ({ company, description_text });
  it("keeps Indonesian and English tech job ads", () => {
    expect(isThreadsJobPost(post("@loker.jogja", "WE ARE HIRING – FULLSTACK DEVELOPER Lokasi: Yogyakarta"))).toBeNull();
    expect(isThreadsJobPost(post("@a", "Lowongan Backend Engineer Golang, remote"))).toBeNull();
  });
  it("drops other languages, bot answers and non-tech posts", () => {
    expect(isThreadsJobPost(post("@viumavaga", "NOVA VAGA | Desenvolvedor Fullstack Java"))).toMatch(/not in Indonesian/);
    expect(isThreadsJobPost(post("@hoanganit", "HOT JOBS IT • BẢN TIN VIỆC LÀM MỚI NHẤT developer"))).toMatch(/not in Indonesian/);
    expect(isThreadsJobPost(post("@tailf.app", "크라우드웍스 Machine Learning Engineer"))).toMatch(/not in Indonesian/);
    expect(isThreadsJobPost(post("@meta.ai", "Ini lowongan remote buat programmer"))).toMatch(/AI answer/);
    expect(isThreadsJobPost(post("@x", "We're hiring SEO Specialist"))).toMatch(/no tech role/);
  });
});

describe("JobStreet search cards (headless Chrome)", () => {
  const now = Date.parse("2026-12-03T05:00:00Z");
  it("reads Indonesian and English relative dates", async () => {
    const { jobStreetAgo } = await import("./sources");
    expect(jobStreetAgo("3 hari yang lalu", now)).toBe("2026-11-30T05:00:00.000Z");
    expect(jobStreetAgo("2 menit yang lalu", now)).toBe("2026-12-03T04:58:00.000Z");
    expect(jobStreetAgo("30+ hari yang lalu", now)).toBe("2026-11-03T05:00:00.000Z");
    expect(jobStreetAgo("5h ago", now)).toBe("2026-12-03T00:00:00.000Z");
    expect(jobStreetAgo("Baru saja", now)).toBe("2026-12-03T05:00:00.000Z");
    expect(jobStreetAgo("Kemarin", now)).toBe("2026-12-02T05:00:00.000Z");
    expect(jobStreetAgo("2 hours ago", now)).toBe("2026-12-03T03:00:00.000Z");
    expect(jobStreetAgo("Featured", now)).toBeNull();
  });

  it("maps a card to a job", async () => {
    const { mapJobStreetCard } = await import("./sources");
    const job = mapJobStreetCard(
      { id: "96273491", title: "Backend Developer", company: "PT Contoh", locations: ["Denpasar", "Bali", "Bali"], salary: "Rp 8.000.000 – Rp 10.000.000 per month", teaser: "Build APIs", bullets: ["Go", "<b>"], ago: "1 jam yang lalu" },
      "JobStreet: Backend",
      now,
    );
    expect(job).toMatchObject({
      source: "jobstreet",
      external_id: "96273491",
      url: "https://id.jobstreet.com/job/96273491",
      location: "Denpasar, Bali",
      posted_at: "2026-12-03T04:00:00.000Z",
      description_html: "<p>Build APIs</p><ul><li>Go</li><li>&lt;b&gt;</li></ul>",
    });
    expect(mapJobStreetCard({ id: "", title: "x", company: "", locations: [], salary: "", teaser: "", bullets: [], ago: "" }, "q")).toBeNull();
  });
});

describe("JobStreet work arrangement", () => {
  const card = { id: "1", title: "Go Developer", company: "PT A", locations: ["Bandung, Jawa Barat"], salary: "", teaser: "", bullets: [], ago: "" };
  it("reads the note next to the place", () => {
    expect(mapJobStreetCard({ ...card, arrangement: "(Jarak jauh)" }, "q")).toMatchObject({ location: "Remote · Bandung, Jawa Barat", tags: ["Remote"] });
    expect(mapJobStreetCard({ ...card, arrangement: "(Hibrid)" }, "q")).toMatchObject({ location: "Bandung, Jawa Barat (hybrid)", tags: [] });
    expect(mapJobStreetCard({ ...card, arrangement: "" }, "q")).toMatchObject({ location: "Bandung, Jawa Barat" });
  });
});

describe("search pages without jobs", () => {
  it("is an error when the site refuses, or when no keyword finds a single job", () => {
    expect(() => checkSearchPages(["a", "b"], ['"a" HTTP 403', '"b" HTTP 403'], 0)).toThrow("refused");
    expect(() => checkSearchPages(["a", "b", "c"], [], 0)).toThrow("may have changed");
    expect(() => checkSearchPages(["a"], [], 0)).not.toThrow();
    expect(() => checkSearchPages(["a", "b", "c"], [], 4)).not.toThrow();
  });
});

describe("JobStreet job page", () => {
  it("builds safe HTML from the page tree", async () => {
    const { safeHtml } = await import("./full-ads");
    const html = safeHtml([
      ["DIV", ["Plain text div"]],
      ["H2", ["Skills"]],
      ["UL", [["LI", ["Python <3"]], ["LI", [["B", ["Bold"]], " item"]]]],
      ["A", ["link text"]],
      ["DIV", [["P", ["inside"]], ["BR", []]]],
      ["P", ["   "]],
    ]);
    expect(html).toBe("<p>Plain text div</p><h3>Skills</h3><ul><li>Python &lt;3</li><li><strong>Bold</strong> item</li></ul>link text<p>inside</p><br>");
  });

  it("adds the employer questions to the description", async () => {
    const { jobStreetDescription, fullAdMark } = await import("./full-ads");
    const d = jobStreetDescription({ tree: [["P", ["Full ad"]]], text: "Full ad", questions: ["Berapa gaji bulanan yang kamu inginkan?"], workType: "", salary: "", classification: "", location: "" });
    expect(d.description_html).toBe(`${fullAdMark("jobstreet")}<p>Full ad</p><h3>Employer questions</h3><ul><li>Berapa gaji bulanan yang kamu inginkan?</li></ul>`);
    expect(d.description_text).toBe("Full ad\n\nEmployer questions:\n• Berapa gaji bulanan yang kamu inginkan?");
  });
});

describe("Glints job page", () => {
  it("drops Glints' empty spacer paragraphs and lists the requirements", async () => {
    const { glintsDescription, fullAdMark } = await import("./full-ads");
    const d = glintsDescription({
      tree: [["P", ["QUALIFICATIONS:"]], ["P", [["BR", []]]], ["P", ["- 1 to 3 years"]]],
      text: "QUALIFICATIONS:\n\n\n\n- 1 to 3 years",
      requirements: ["Skills: Selenium, Katalon"],
      employmentType: "FULL_TIME",
      category: "QA",
      closed: false,
    });
    expect(d.description_html).toBe(`${fullAdMark("glints")}<p>QUALIFICATIONS:</p><p>- 1 to 3 years</p><h3>Job requirements</h3><ul><li>Skills: Selenium, Katalon</li></ul>`);
    expect(d.description_text).toBe("QUALIFICATIONS:\n\n- 1 to 3 years\n\nJob requirements:\n• Skills: Selenium, Katalon");
  });
});

describe("formatPay", () => {
  it("writes Glints pay ranges without rounding them away", async () => {
    const { formatPay } = await import("./full-ads");
    expect(formatPay({ min: 1_000_000, max: 1_500_000, currency: "IDR", unit: "MONTH" })).toBe("Rp 1–1.5 jt /month");
    expect(formatPay({ min: 8_000_000, max: 8_000_000, currency: "IDR", unit: "MONTH" })).toBe("Rp 8 jt /month");
    expect(formatPay({ min: 1_000_000, max: 1_040_000, currency: "IDR", unit: "MONTH" })).toBe("Rp 1.000.000–1.040.000 /month");
    expect(formatPay({ min: 1_000_000, max: 1_000_001, currency: "IDR", unit: "MONTH" })).toBe("Rp 1 jt /month");
    expect(formatPay({ min: 3000, max: 4000, currency: "USD", unit: "MONTH" })).toBe("USD 3,000–4,000 /month");
  });
});

describe("jobPostingFromText", () => {
  it("reads a JobPosting block that web search returned instead of text", async () => {
    const { jobPostingFromText } = await import("./sources");
    const text = '```json\n{"@context":"https://schema.org/","@type":"JobPosting","title":"Senior Backend Engineer I - Money","description":"<p>Founded to transform retail finance</p>","datePosted":"2026-11-30","hiringOrganization":{"@type":"Organization","name":"Ajaib"},"jobLocation":{"@type":"Place","address":{"addressLocality":"Jakarta","addressCountry":"ID"}}}\n```';
    expect(jobPostingFromText(text)).toEqual({
      title: "Senior Backend Engineer I - Money",
      company: "Ajaib",
      html: "<p>Founded to transform retail finance</p>",
      postedAt: "2026-11-30T00:00:00.000Z",
      location: "Jakarta, ID",
    });
    expect(jobPostingFromText("Plain posting text")).toBeNull();
  });
});

describe("postTitle", () => {
  it("drops a field label glued to the end of a post's first line", async () => {
    const { postTitle } = await import("./sources");
    expect(postTitle("Hiring: Backend Software Developer Location")).toBe("Hiring: Backend Software Developer");
    expect(postTitle("Hiring QA Engineer | Lokasi:")).toBe("Hiring QA Engineer");
    expect(postTitle("Location")).toBe("Location");
    expect(postTitle("Hiring: QA Engineer (AI Platform & Automation)")).toBe("Hiring: QA Engineer (AI Platform & Automation)");
  });
});

describe("postHeadline", () => {
  it("skips a greeting and takes the line that names the job", async () => {
    const { postHeadline } = await import("./sources");
    expect(postHeadline("hi, tech job seekers! ♡", "hi, tech job seekers! ♡\n\nAcme is hiring 2 Software Engineer Interns in South Jakarta.\n\nbasic knowledge of Go")).toBe("Acme is hiring 2 Software Engineer Interns in South Jakarta.");
    expect(postHeadline("CHECK THIS!", "CHECK THIS!\nRemote for developers\nPosition: Junior Web Developer")).toBe("Junior Web Developer");
    expect(postHeadline("📢 ACME IS HIRING!", "📢 ACME IS HIRING!\n📋𝗥𝗼𝗹𝗲 : Fullstack Development (Full-time)")).toBe("Fullstack Development (Full-time)");
  });
  it("keeps an opening line that names the job, or when no line does", async () => {
    const { postHeadline } = await import("./sources");
    expect(postHeadline("Hiring: Backend Developer", "Position: Data Analyst")).toBe("Hiring: Backend Developer");
    expect(postHeadline("Fluent in Indonesian?", "Fluent in Indonesian?\nAcme is hiring linguists")).toBe("Fluent in Indonesian?");
  });
});

describe("jobPostingFromText, cut off", () => {
  it("reads the fields of a JobPosting block that was truncated", async () => {
    const { jobPostingFromText } = await import("./sources");
    const text = '```json\n{"@type":"JobPosting","title":"Senior Backend Engineer","description":"<p>Founded to transform \\"retail\\" finance</p><ul><li>Experience: ';
    expect(jobPostingFromText(text)).toMatchObject({ title: "Senior Backend Engineer", html: '<p>Founded to transform "retail" finance</p><ul><li>Experience: ' });
  });
});
