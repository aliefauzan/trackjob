import { describe, expect, it } from "vitest";
import { locationAllowed, mapAshby, mapDealls, mapGreenhouse, mapLever, mapMyCareersFuture, mapTechInAsia } from "./boards";

const KEYS = ["Indonesia", "Singapore", "Remote", "APAC", "Worldwide"];
const co = (ats: "greenhouse" | "lever" | "ashby") => ({ ats, slug: "acme", name: "Acme" });

describe("locationAllowed", () => {
  it("keeps places you listed", () => {
    expect(locationAllowed("Jakarta, Indonesia", KEYS)).toBe(true);
    expect(locationAllowed("SG - Singapore", KEYS)).toBe(true);
    expect(locationAllowed("Remote - APAC", KEYS)).toBe(true);
  });
  it("keeps plain remote, drops remote inside another country", () => {
    expect(locationAllowed("Remote", KEYS)).toBe(true);
    expect(locationAllowed("Fully Remote", KEYS)).toBe(true);
    expect(locationAllowed("Remote - USA", KEYS)).toBe(false);
    expect(locationAllowed("San Francisco · Remote", KEYS)).toBe(false);
    expect(locationAllowed("Poland · Warsaw · Remote", KEYS)).toBe(false);
  });
  it("drops other places, keeps everything when no keywords are set", () => {
    expect(locationAllowed("New York, NY", KEYS)).toBe(false);
    expect(locationAllowed("New York, NY", [])).toBe(true);
  });
});

describe("career board mappers", () => {
  it("maps a Greenhouse job and decodes its HTML", () => {
    const j = mapGreenhouse({ id: 42, title: "Backend Engineer", absolute_url: "https://x/42", location: { name: "Singapore" }, content: "&lt;p&gt;Build &amp;amp; run&lt;/p&gt;", first_published: "2026-12-10T10:00:00-05:00", departments: [{ name: "Eng" }] }, co("greenhouse"));
    expect(j).toMatchObject({ source: "greenhouse", external_id: "acme:42", company: "Acme", location: "Singapore", url: "https://x/42" });
    expect(j?.description_html).toContain("<p>");
    expect(j?.posted_at).toBe("2026-12-10T15:00:00.000Z");
  });
  it("maps a Lever job with epoch milliseconds", () => {
    const j = mapLever({ id: "abc", text: "SRE", hostedUrl: "https://jobs.lever.co/acme/abc", categories: { location: "Jakarta", commitment: "Full-time", team: "Infra" }, createdAt: 1797000000000, description: "<p>Hi</p>", workplaceType: "remote" }, co("lever"));
    expect(j).toMatchObject({ source: "lever", external_id: "acme:abc", title: "SRE", location: "Jakarta · Remote", employment_type: "Full-time" });
    expect(j?.posted_at).toBe(new Date(1797000000000).toISOString());
  });
  it("maps an Ashby job and skips unlisted ones", () => {
    const base = { id: "u1", title: "Software Engineer", location: "Singapore", secondaryLocations: [{ location: "Remote (APAC)" }], isRemote: true, employmentType: "FullTime", publishedAt: "2026-12-01T00:00:00.000+00:00", jobUrl: "https://jobs.ashbyhq.com/acme/u1", descriptionHtml: "<p>x</p>", descriptionPlain: "x" };
    expect(mapAshby(base, co("ashby"))).toMatchObject({ source: "ashby", location: "Singapore · Remote (APAC) · Remote", employment_type: "Full Time" });
    expect(mapAshby({ ...base, isListed: false }, co("ashby"))).toBeNull();
  });
});

describe("job board mappers", () => {
  it("maps a Dealls job with salary and the last-hiring date", () => {
    const j = mapDealls({ id: "d1", role: "Backend Engineer", slug: "backend-engineer", company: { name: "PT A", slug: "pt-a" }, city: { name: "Jakarta" }, country: { name: "Indonesia" }, workplaceType: "onSite", employmentTypes: ["fullTime"], publishedAt: "2026-09-01T00:00:00.000Z", lastActivelyHiringAt: "2026-12-15T00:00:00.000Z", salaryRange: { start: 8000000, end: 12000000 }, skills: [{ name: "Go" }] }, "Dealls: backend");
    expect(j).toMatchObject({ source: "dealls", url: "https://dealls.com/loker/backend-engineer~pt-a", location: "Jakarta · Indonesia · on Site", salary: "IDR 8,000,000–12,000,000 /mo", posted_at: "2026-12-15T00:00:00.000Z" });
  });
  it("maps a Tech in Asia job and hides a hidden salary", () => {
    const j = mapTechInAsia({ id: "t1", status: "published", title: "DevOps Engineer", company: { name: "B" }, city: { name: "Jakarta", country: { name: "Indonesia" } }, work_arrangement: "hybrid", description: "<p>d</p>", published_at: "2026-12-16 17:01:01", is_salary_visible: false, salary_min: 1, salary_max: 2, job_type: { name: "Full-time" } }, "q");
    expect(j).toMatchObject({ source: "techinasia", url: "https://www.techinasia.com/jobs/t1", location: "Jakarta · Indonesia · hybrid", salary: null });
  });
  it("maps a MyCareersFuture job", () => {
    const j = mapMyCareersFuture({ title: "Software Engineer", metadata: { jobPostId: "MCF-1", jobDetailsUrl: "https://mcf/1", newPostingDate: "2026-12-17" }, postedCompany: { name: "C PTE. LTD." }, salary: { minimum: 5000, maximum: 7000, type: { salaryType: "Monthly" } }, skills: [{ skill: "Python" }], employmentTypes: [{ employmentType: "Full Time" }] }, "q");
    expect(j).toMatchObject({ source: "mycareersfuture", external_id: "MCF-1", company: "C PTE. LTD.", salary: "SGD 5,000–7,000 /mo", location: "Singapore" });
  });
});
