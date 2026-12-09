import { describe, expect, it } from "vitest";
import { quickFit, skillTokens, type QuickFitContext } from "./quick-fit";

const now = Date.parse("2026-12-02T00:00:00Z");
const ctx: QuickFitContext = {
  roles: ["Backend Engineer", "DevOps Engineer", "AI Engineer", "Site Reliability Engineer", "Full Stack Developer"],
  skills: skillTokens(["Go", "TypeScript/JavaScript (Node.js)", "Google Cloud (Cloud Run, Pub/Sub)", "Docker", "Kubernetes", "PostgreSQL"]),
  maxYears: 3,
  home: ["indonesia", "jakarta", "bali"],
  now,
};
const job = (over: Partial<Parameters<typeof quickFit>[0]>) => ({
  title: "Backend Engineer",
  company: "Acme",
  location: "Jakarta, Indonesia",
  description_text: "We use Go, Docker and PostgreSQL.",
  posted_at: "2026-11-30T00:00:00Z",
  seniority: null,
  ...over,
});

describe("skillTokens", () => {
  it("splits groups and slash pairs but keeps short slash names whole", () => {
    const t = skillTokens(["TypeScript/JavaScript (Node.js)", "Google Cloud (Cloud Run, Pub/Sub)", "Go"]);
    expect(t).toEqual(expect.arrayContaining(["TypeScript", "JavaScript", "Node.js", "Google Cloud", "Cloud Run", "Pub/Sub", "Go", "Golang", "GCP"]));
    expect(t).not.toContain("Sub");
  });
});

describe("quickFit", () => {
  it("rates a searched role with CV skills in a home location high", () => {
    const fit = quickFit(job({}), ctx);
    expect(fit.score).toBeGreaterThanOrEqual(75);
    expect(fit.matched).toEqual(expect.arrayContaining(["role: backend engineer", "Go", "Docker", "PostgreSQL"]));
  });

  it("treats spelling variants of a role as the same role", () => {
    expect(quickFit(job({ title: "Back-end Developer" }), ctx).matched[0]).toBe("role: backend");
    expect(quickFit(job({ title: "Fullstack Engineer" }), ctx).matched[0]).toBe("role: full stack");
    expect(quickFit(job({ title: "SRE" }), ctx).matched[0]).toBe("role: sre");
  });

  it("caps non-engineering titles even when they name a role word", () => {
    expect(quickFit(job({ title: "Presales AI Engineer" }), ctx).score).toBeLessThanOrEqual(15);
    expect(quickFit(job({ title: "Teknisi Elektronik", description_text: "" }), ctx).score).toBeLessThanOrEqual(15);
    expect(quickFit(job({ title: "Enterprise Account Officer for AI Training" }), ctx).score).toBeLessThanOrEqual(15);
  });

  it("penalises senior titles, high year asks, onsite abroad and old posts", () => {
    const base = quickFit(job({}), ctx).score;
    expect(quickFit(job({ title: "Senior Backend Engineer" }), ctx).score).toBeLessThan(base - 20);
    expect(quickFit(job({ description_text: "Minimum 5 years of experience with Go." }), ctx).gaps).toContain("asks 5+ yrs");
    expect(quickFit(job({ location: "Toronto, Ontario, Canada" }), ctx).gaps).toContain("onsite abroad");
    expect(quickFit(job({ posted_at: "2026-10-01T00:00:00Z" }), ctx).gaps).toContain("over a month old");
  });

  it("does not punish onsite jobs in a country the user searches on purpose", () => {
    const withTargets = { ...ctx, targets: ["singapore"] };
    const sg = quickFit(job({ location: "Singapore, Singapore" }), withTargets);
    expect(sg.gaps).toContain("onsite abroad (searched)");
    expect(sg.score).toBeGreaterThan(quickFit(job({ location: "Toronto, Canada" }), withTargets).score);
    expect(sg.score).toBeLessThan(quickFit(job({}), withTargets).score);
  });

  it("boosts remote and junior roles", () => {
    const fit = quickFit(job({ title: "Junior Backend Engineer", location: "Remote · Asia Only" }), ctx);
    expect(fit.matched).toEqual(expect.arrayContaining(["junior-friendly", "remote"]));
  });

  it("drops the junior bonus when the posting asks for 2+ years, and reads years in the title", () => {
    const fit = quickFit(job({ title: "Junior Backend Engineer", description_text: "Minimal 2 tahun pengalaman dengan Go." }), ctx);
    expect(fit.matched).not.toContain("junior-friendly");
    expect(fit.gaps).toContain("asks 2+ yrs");
    expect(quickFit(job({ title: "DevOps Engineer with 2 - 3 Years of Experience", description_text: "" }), ctx).gaps).toContain("asks 2+ yrs");
    expect(quickFit(job({ title: "Backend Engineer II, Payments" }), ctx).gaps).toContain("senior role");
  });

  it("counts Go and Golang once", () => {
    const fit = quickFit(job({ description_text: "Go (Golang) services on GCP and Google Cloud." }), ctx);
    expect(fit.matched.filter((m) => m === "Go" || m === "Golang")).toEqual(["Go"]);
    expect(fit.matched).not.toContain("GCP");
  });

  it("flags search-result pages and listicles", () => {
    expect(quickFit(job({ title: "105 Automation Engineer Jobs in Indonesia (2 new)" }), ctx).score).toBeLessThan(10);
    expect(quickFit(job({ title: "Lowongan DevOps Engineer Terbaru" }), ctx).score).toBeLessThan(10);
  });

  it("does not sink a searched role just because its posting is one line", () => {
    const thin = quickFit(job({ title: "Site Reliability Engineer", description_text: "You will join the SRE team." }), ctx);
    expect(thin.gaps).toContain("short description");
    expect(thin.score).toBeGreaterThanOrEqual(70);
  });

  it("treats remote-for-another-region as not remote", () => {
    const fit = quickFit(job({ title: "Junior Forward Deployed AI Engineer - Remote - Latin America", location: "Manaus, Brazil" }), ctx);
    expect(fit.gaps).toContain("other region only");
    expect(fit.matched).not.toContain("remote");
  });

  it("marks job-board re-listings", () => {
    expect(quickFit(job({ company: "learn4good.com" }), ctx).gaps).toContain("job-board re-listing");
  });

  it("flags social posts that are not a single job", () => {
    expect(quickFit(job({ title: "Send me a DM of this post" }), ctx).score).toBeLessThan(10);
  });

  it("does not match a skill inside another word", () => {
    const fit = quickFit(job({ description_text: "Good communication and a google account." }), ctx);
    expect(fit.matched).not.toContain("Go");
  });
});
