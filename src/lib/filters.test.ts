import { afterEach, describe, expect, it, vi } from "vitest";
import { searchConfigSchema, type SearchConfig } from "./config";
import { ageDays, expireStaleJobs, filterReason, looksRemote, onsiteIsFine, requiredYears } from "./filters";

// filters.ts also exposes DB-backed helpers; keep those dependencies out of unit tests.
const m = vi.hoisted(() => ({ listJobs: vi.fn(), skipJob: vi.fn(), getConfig: vi.fn() }));
vi.mock("./repo", () => ({ listJobs: m.listJobs, skipJob: m.skipJob }));
vi.mock("./settings", () => ({ getConfig: m.getConfig }));

const cfg = (over: Partial<SearchConfig> = {}): SearchConfig => searchConfigSchema.parse(over);

describe("requiredYears", () => {
  it("reads '3+ years of experience'", () => {
    const r = requiredYears("We need 3+ years of experience building iOS apps.");
    expect(r?.years).toBe(3);
    expect(r?.snippet).toContain("3+ years of experience");
  });

  it("reads Indonesian 'minimal 3 tahun pengalaman'", () => {
    expect(requiredYears("Minimal 3 tahun pengalaman di bidang mobile development")?.years).toBe(3);
  });

  it("uses the lower bound of a range", () => {
    expect(requiredYears("2-4 years of professional experience with Flutter")?.years).toBe(2);
    expect(requiredYears("3 to 5 years of relevant experience")?.years).toBe(3);
    expect(requiredYears("Pengalaman kerja minimal 3 hingga 5 tahun di bidang frontend")?.years).toBe(3);
    expect(requiredYears("Pengalaman 1 s/d 5 tahun sebagai programmer")?.years).toBe(1);
  });

  it("does not read the company's own age as a requirement", () => {
    expect(requiredYears("We are an IT consulting company with more than 10 years of consolidated experience in the sector.")).toBeNull();
    expect(requiredYears("We have over 12 years of industry experience.")).toBeNull();
    expect(requiredYears("We are looking for a developer with more than 5 years of experience.")?.years).toBe(5);
    expect(requiredYears("You worked at a product company. At least 5 years of professional experience.")?.years).toBe(5);
  });

  it("ignores an upper limit", () => {
    expect(requiredYears("IPK min. 2,75 serta masa studi S1 max. 6 tahun. Lebih disukai memiliki pengalaman")).toBeNull();
  });

  it("ignores the senior figure of an ad for several levels", () => {
    expect(requiredYears("Minimum 2 years in backend development (Junior–Middle) / minimum 5 years (Senior).")?.years).toBe(2);
    expect(requiredYears("Middle: minimum 3 years of experience. Senior level: Minimum 5 years of experience.")?.years).toBe(3);
    expect(requiredYears("Minimum 5 years of experience as a senior developer")?.years).toBe(5);
  });

  it("keeps the highest requirement when several are listed", () => {
    expect(requiredYears("1+ years of experience with Swift. 4 years of professional experience in iOS.")?.years).toBe(4);
  });

  it("ignores numbers that are not about experience", () => {
    expect(requiredYears("The migration took 2 years to complete")).toBeNull();
    expect(requiredYears("Nice to have: 5 years of experience with Go")).toBeNull();
    expect(requiredYears("Applicants must be at least 21 years old")).toBeNull();
    expect(requiredYears("Our company was founded 12 years ago and has deep industry experience")).toBeNull();
  });

  it("ignores implausible values", () => {
    expect(requiredYears("20 years of experience required")).toBeNull();
  });
});

describe("filterReason", () => {
  it("knows the Indonesian Staff, a plain employee, from the Staff level", () => {
    const c = cfg({ excludeTitleKeywords: ["Staff"] });
    const reason = (title: string) => filterReason({ title, company: "Acme" }, c);
    for (const t of ["Staff IT Programmer", "Fullstack Developer Staff", "Web & IT Staff", "STAFF IT (Programmer)"]) expect(reason(t)).toBeNull();
    for (const t of ["Staff Software Engineer", "Staff Backend Developer", "Web Staff Engineer", "IT Staff Software Engineer", "Kitchen Staff (Cloud Kitchen)"]) expect(reason(t)).toBe('title contains "Staff"');
  });

  const job = { title: "iOS Developer", company: "Acme", description_text: "Swift and SwiftUI. 1 year of experience.", seniority: "Entry level" };

  it("passes a job that matches no rule", () => {
    expect(filterReason(job, cfg())).toBeNull();
  });

  it("excludes by title keyword on word boundaries", () => {
    const c = cfg({ excludeTitleKeywords: ["Senior"] });
    expect(filterReason({ ...job, title: "Senior iOS Developer" }, c)).toBe('title contains "Senior"');
    expect(filterReason({ ...job, title: "Seniority Analyst" }, c)).toBeNull();
  });

  it("excludes companies by case-insensitive substring", () => {
    expect(filterReason({ ...job, company: "BairesDev LLC" }, cfg({ excludeCompanies: ["bairesdev"] }))).toBe('excluded company "bairesdev"');
  });

  it("excludes by LinkedIn seniority label", () => {
    const c = cfg({ excludeSeniority: ["mid_senior"] });
    const plain = { ...job, description_text: "Swift and SwiftUI." };
    expect(filterReason({ ...plain, seniority: "Mid-Senior level" }, c)).toBe('seniority "Mid-Senior level"');
    expect(filterReason({ ...plain, seniority: "mid-senior LEVEL" }, c)).toBe('seniority "Mid-Senior level"');
    expect(filterReason({ ...plain, seniority: "Mid-Senior level", description_text: "At least 3 years of experience." }, c)).toBe('seniority "Mid-Senior level"');
    expect(filterReason(plain, c)).toBeNull();
  });

  it("believes the ad over LinkedIn's level when the ad is open to beginners", () => {
    const c = cfg({ excludeSeniority: ["mid_senior", "director"] });
    const ad = (over: object) => filterReason({ ...job, description_text: "Docker and CI/CD.", seniority: "Mid-Senior level", ...over }, c);
    expect(ad({ title: "Jr. DevOps Engineer" })).toBeNull();
    expect(ad({ title: "DevOps Engineer (Junior - Middle)" })).toBeNull();
    expect(ad({ description_text: "Minimum of 1–2 years of experience in AI/ML Engineering." })).toBeNull();
    expect(ad({ description_text: "Welcome for fresh graduates with internship experience." })).toBeNull();
    expect(ad({ title: "Junior Engineer", seniority: "Director" })).toBe('seniority "Director"');
  });

  it("keeps a title that names a beginner level next to a higher one", () => {
    const c = cfg({ excludeTitleKeywords: ["Senior", "Architect", "Lead", "Manager"] });
    const why = (title: string) => filterReason({ ...job, title }, c);
    expect(why("Software Architect Intern")).toBeNull();
    expect(why("Junior & Senior Full Stack Web Developer")).toBeNull();
    expect(why("Test Automation Engineer (junior- senior level)")).toBeNull();
    expect(why("Middle to Senior Data Engineer")).toBe('title contains "Senior"');
    expect(why("IT Supervisor / Junior Manager")).toBe('title contains "Manager"');
  });

  it("excludes by description keyword", () => {
    const c = cfg({ excludeDescriptionKeywords: ["clearance"] });
    expect(filterReason({ ...job, description_text: "Requires an active security clearance" }, c)).toBe('description contains "clearance"');
  });

  it("drops postings that ask for more years than allowed", () => {
    const c = cfg({ maxYearsRequired: 2 });
    expect(filterReason({ ...job, description_text: "5+ years of experience in Swift" }, c)).toMatch(/^asks for 5\+ years/);
    expect(filterReason({ ...job, description_text: "2 years of experience in Swift" }, c)).toBeNull();
  });

  it("requires at least one keyword when configured", () => {
    const c = cfg({ requireAnyKeywords: ["Swift", "Flutter"] });
    expect(filterReason({ ...job, title: "Backend Developer", description_text: "Java and Spring" }, c)).toBe("none of the required keywords found");
    expect(filterReason({ ...job, title: "Backend Developer", description_text: "We also use Swift" }, c)).toBeNull();
  });

  it("reports the first matching rule (title before company)", () => {
    const c = cfg({ excludeTitleKeywords: ["Lead"], excludeCompanies: ["Acme"] });
    expect(filterReason({ ...job, title: "Lead iOS Developer" }, c)).toBe('title contains "Lead"');
  });
});

describe("ageDays", () => {
  afterEach(() => vi.useRealTimers());

  it("measures from the posted date when known", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    // Day-precision dates are read as local midnight, so allow for any time zone.
    const days = ageDays({ posted_at: "2026-10-10", scraped_at: "2026-10-12T00:00:00Z" });
    expect(days).toBeGreaterThan(2);
    expect(days).toBeLessThan(3.5);
  });

  it("falls back to the scrape time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    expect(ageDays({ posted_at: null, scraped_at: "2026-10-11 12:00:00" })).toBeCloseTo(1, 5);
    expect(ageDays({ posted_at: null, scraped_at: "2026-10-12T00:00:00.000Z" })).toBeCloseTo(0.5, 5);
  });

  it("treats unparseable dates as fresh", () => {
    expect(ageDays({ posted_at: "not a date", scraped_at: "" })).toBe(0);
  });
});

describe("onsiteIsFine", () => {
  const q = (location: string, remoteOnly: boolean, enabled = true) => ({ keywords: "Backend", location, remoteOnly, enabled });
  it("keeps an onsite job from a remote search when another search covers the place", () => {
    const queries = [q("Indonesia", false), q("Singapore", true), q("Japan", false, false)];
    expect(onsiteIsFine("Jakarta, Indonesia", queries)).toBe(true);
    expect(onsiteIsFine("Singapore, Singapore", queries)).toBe(false);
    expect(onsiteIsFine("Tokyo, Japan", queries)).toBe(false);
    expect(onsiteIsFine(null, queries)).toBe(false);
  });
});

describe("expireStaleJobs", () => {
  it("skips an ad past its last day to apply, also when the age limit is off, but not one you added", async () => {
    const ad = { source: "agentreach", title: "Backend Engineer", company: "Acme", stage: "new", starred: 0, posted_at: null, scraped_at: new Date().toISOString() };
    m.listJobs.mockResolvedValue([
      { ...ad, id: 1, description_text: "Batas waktu lamaran 10 Des 2025" },
      { ...ad, id: 2, description_text: "Batas waktu lamaran 10 Des 2099" },
      { ...ad, id: 3, description_text: "Batas waktu lamaran 10 Des 2025", source: "manual" },
    ]);
    m.getConfig.mockResolvedValue(cfg({ maxJobAgeDays: 0 }));
    m.skipJob.mockResolvedValue(true);
    expect(await expireStaleJobs()).toBe(1);
    expect(m.skipJob.mock.calls).toEqual([[1, "no longer accepting applications", "Expired: no longer accepting applications"]]);
  });
});

describe("looksRemote", () => {
  it("keeps postings that say remote or WFH", () => {
    expect(looksRemote({ title: "Backend Engineer", location: "Indonesia (Remote)" })).toBe(true);
    expect(looksRemote({ title: "Dev", location: "Jakarta", description_text: "Fully WFH, flexible hours" })).toBe(true);
  });
  it("drops onsite postings", () => {
    expect(looksRemote({ title: "DevOps Engineer", location: "Warsaw, Poland", description_text: "Office in Warsaw." })).toBe(false);
    expect(looksRemote({ title: "Software Engineer II (Onsite)", location: "Aurora, CO", description_text: "remote not available" })).toBe(false);
  });
});


describe("requiredYears: decimals", () => {
  it("reads 2.5 years as 2.5, not 5", () => {
    expect(requiredYears("About You • Minimum 2.5 years of experience as an iOS developer.")?.years).toBe(2.5);
  });
});
