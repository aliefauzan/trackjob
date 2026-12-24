import type { ExtraSourcesConfig } from "../config";
import { htmlToText } from "./linkedin";
import { escapeHtml, type SourceJob } from "./sources";

/**
 * More free sources with public JSON APIs (no login, no credits):
 *
 * - Company career boards on Greenhouse, Lever and Ashby. Each board returns every
 *   open job of one company, so jobs are kept only when the location names one of
 *   `ats.locationKeywords`. The keyword check on the title happens in the pipeline.
 * - Dealls, Tech in Asia and Karirhub (Indonesia), MyCareersFuture (Singapore).
 */

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

type Rec = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v));
const rec = (v: unknown): Rec => (v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {});
const list = (v: unknown): Rec[] => (Array.isArray(v) ? (v.filter((x) => x && typeof x === "object") as Rec[]) : []);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const iso = (v: unknown) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  // Epoch seconds (10 digits) or milliseconds (13 digits), else a date string. "2026-12-24 11:12:46" without a zone is UTC.
  const text = String(v).replace(" ", "T");
  const d = Number.isFinite(n) && /^\d{9,13}$/.test(String(v)) ? new Date(String(v).length > 11 ? n : n * 1000) : new Date(/T[\d:.]+$/.test(text) ? `${text}Z` : text);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const money = (min: unknown, max: unknown, cur: string, per: string) => {
  const a = Number(min) || 0;
  const b = Number(max) || 0;
  if (!a && !b) return null;
  const f = (x: number) => x.toLocaleString("en-US");
  // Only a top figure: "up to", or it reads as the exact pay.
  return `${a ? "" : "Up to "}${cur} ${a && b && a !== b ? `${f(a)}–${f(b)}` : f(a || b)}${per ? ` /${per}` : ""}`;
};
const para = (text: string) => (text ? `<p>${escapeHtml(text).replace(/\n/g, "<br>")}</p>` : "");

async function getJson(url: string, init?: RequestInit, attempt = 0): Promise<unknown> {
  try {
    const res = await fetch(url, { ...init, headers: { "User-Agent": UA, Accept: "application/json", ...(init?.headers ?? {}) }, signal: AbortSignal.timeout(45_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${new URL(url).host}`);
    return await res.json();
  } catch (e) {
    // A dropped connection or a timeout is usually gone on the second try; an HTTP error is not.
    if (attempt >= 1 || /^HTTP \d/.test((e as Error).message)) throw e;
    await sleep(2500);
    return getJson(url, init, attempt + 1);
  }
}

/** The jobs in a site's answer. An answer without a list is a changed site, not "no jobs today". */
const jobsIn = (v: unknown): Rec[] => {
  if (!Array.isArray(v)) throw new Error("the answer has no list of jobs (the site may have changed)");
  return list(v);
};

/** Greenhouse sends the job HTML entity-encoded ("&lt;p&gt;"). */
const decodeEntities = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");

// --- Company career boards (ATS) ---------------------------------------------

export type AtsCompany = ExtraSourcesConfig["ats"]["companies"][number];

/**
 * "Singapore", "Remote - APAC", "Jakarta, Indonesia" and plain "Remote" pass.
 * "San Francisco, CA" and "Remote - USA" do not: "remote" next to another place
 * means remote inside that place.
 */
export function locationAllowed(location: string, keywords: string[]): boolean {
  const keys = keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (!keys.length) return true;
  const hay = location.toLowerCase();
  if (keys.some((k) => k !== "remote" && hay.includes(k))) return true;
  if (!keys.includes("remote") || !hay.includes("remote")) return false;
  return !/[a-z]{2,}/.test(hay.replace(/remote|hybrid|only|work from home|wfh|fully|100%/g, ""));
}

const titleCase = (slug: string) => slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

export function mapGreenhouse(j: Rec, c: AtsCompany): SourceJob | null {
  const id = str(j.id);
  const title = str(j.title);
  if (!id || !title) return null;
  const html = decodeEntities(str(j.content));
  const offices = list(j.offices).map((o) => str(o.name)).filter(Boolean);
  return {
    source: "greenhouse",
    external_id: `${c.slug}:${id}`,
    url: str(j.absolute_url) || `https://job-boards.greenhouse.io/${c.slug}/jobs/${id}`,
    title,
    company: c.name || titleCase(c.slug),
    company_logo: null,
    location: [str(rec(j.location).name), ...offices].filter((v, i, a) => v && a.indexOf(v) === i).join(" · "),
    employment_type: null,
    description_html: html,
    description_text: htmlToText(html),
    posted_at: iso(j.first_published ?? j.updated_at),
    salary: null,
    tags: list(j.departments).map((d) => str(d.name)).filter(Boolean),
    query: `Greenhouse: ${c.name || c.slug}`,
  };
}

export function mapLever(j: Rec, c: AtsCompany): SourceJob | null {
  const id = str(j.id);
  const title = str(j.text);
  if (!id || !title) return null;
  const cat = rec(j.categories);
  const lists = list(j.lists).map((l) => `<h3>${escapeHtml(str(l.text))}</h3><ul>${str(l.content)}</ul>`).join("");
  const html = `${str(j.description)}${lists}${str(j.additional)}`;
  const range = rec(j.salaryRange);
  const all = Array.isArray(cat.allLocations) ? cat.allLocations.map(str) : [];
  return {
    source: "lever",
    external_id: `${c.slug}:${id}`,
    url: str(j.hostedUrl) || `https://jobs.lever.co/${c.slug}/${id}`,
    title,
    company: c.name || titleCase(c.slug),
    company_logo: null,
    location: [str(cat.location), ...all, /^(remote|hybrid)$/.test(str(j.workplaceType)) ? titleCase(str(j.workplaceType)) : ""].filter((v, i, a) => v && a.indexOf(v) === i).join(" · "),
    employment_type: str(cat.commitment) || null,
    description_html: html,
    description_text: htmlToText(html),
    posted_at: iso(j.createdAt),
    salary: money(range.min, range.max, str(range.currency) || "USD", str(range.interval).replace(/^per-/, "").replace(/-salary$/, "")),
    tags: [str(cat.team), str(cat.department)].filter(Boolean),
    query: `Lever: ${c.name || c.slug}`,
  };
}

export function mapAshby(j: Rec, c: AtsCompany): SourceJob | null {
  const id = str(j.id);
  const title = str(j.title);
  if (!id || !title || j.isListed === false) return null;
  const secondary = list(j.secondaryLocations).map((l) => str(l.location)).filter(Boolean);
  const html = str(j.descriptionHtml);
  // Ashby sets isRemote on hybrid jobs too: the workplace type is what the job page shows.
  const mode = str(j.workplaceType) || (j.isRemote === true ? "Remote" : "");
  return {
    source: "ashby",
    external_id: `${c.slug}:${id}`,
    url: str(j.jobUrl) || `https://jobs.ashbyhq.com/${c.slug}/${id}`,
    title,
    company: c.name || titleCase(c.slug),
    company_logo: null,
    location: [str(j.location), ...secondary, /^(Remote|Hybrid)$/.test(mode) ? mode : ""].filter((v, i, a) => v && a.indexOf(v) === i).join(" · "),
    employment_type: str(j.employmentType).replace(/([a-z])([A-Z])/g, "$1 $2") || null,
    description_html: html,
    description_text: str(j.descriptionPlain) || htmlToText(html),
    posted_at: iso(j.publishedAt),
    salary: str(rec(j.compensation).compensationTierSummary) || null,
    tags: [str(j.department), str(j.team)].filter(Boolean),
    query: `Ashby: ${c.name || c.slug}`,
  };
}

export async function atsBoard(c: AtsCompany): Promise<SourceJob[]> {
  const slug = encodeURIComponent(c.slug);
  if (c.ats === "greenhouse") {
    const data = rec(await getJson(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`));
    return jobsIn(data.jobs).map((j) => mapGreenhouse(j, c)).filter((j): j is SourceJob => !!j);
  }
  if (c.ats === "lever") {
    const data = await getJson(`https://api.lever.co/v0/postings/${slug}?mode=json`);
    return jobsIn(data).map((j) => mapLever(j, c)).filter((j): j is SourceJob => !!j);
  }
  const data = rec(await getJson(`https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`));
  return jobsIn(data.jobs).map((j) => mapAshby(j, c)).filter((j): j is SourceJob => !!j);
}

export async function fetchAts(cfg: ExtraSourcesConfig["ats"], progress: (m: string) => void, errors: string[], checkStop?: () => Promise<void>): Promise<SourceJob[]> {
  const out: SourceJob[] = [];
  for (const c of cfg.companies) {
    await checkStop?.();
    progress(`Career board — ${c.name || c.slug} (${c.ats})`);
    try {
      const jobs = await atsBoard(c);
      out.push(...jobs.filter((j) => locationAllowed(j.location, cfg.locationKeywords)));
    } catch (e) {
      errors.push(`${c.ats} "${c.slug}": ${(e as Error).message.slice(0, 160)}`);
    }
    await sleep(300);
  }
  return out;
}

// --- Indonesia / Singapore boards ----------------------------------------------

export function mapDealls(j: Rec, query: string): SourceJob | null {
  const id = str(j.id);
  const title = str(j.role);
  const company = rec(j.company);
  if (!id || !title) return null;
  const skills = list(j.skills).map((s) => str(s.name)).filter(Boolean);
  const range = rec(j.salaryRange);
  const where = [str(rec(j.city).name), str(rec(j.country).name), str(j.workplaceType).replace(/([a-z])([A-Z])/g, "$1 $2")].filter(Boolean).join(" · ");
  const teaser = [skills.length ? `Skills: ${skills.join(", ")}` : "", "Full description on the Dealls page."].filter(Boolean).join("\n");
  const slug = str(j.slug);
  const companySlug = str(company.slug);
  return {
    source: "dealls",
    external_id: id,
    url: slug && companySlug ? `https://dealls.com/loker/${slug}~${companySlug}` : `https://dealls.com/loker?search=${encodeURIComponent(title)}`,
    title,
    company: str(company.name),
    company_logo: str(company.logoUrl) || null,
    location: where,
    employment_type: (Array.isArray(j.employmentTypes) ? j.employmentTypes.map(str) : []).join(", ").replace(/([a-z])([A-Z])/g, "$1 $2") || null,
    description_html: para(teaser),
    description_text: teaser,
    // Dealls ads stay up for months: the day the employer was last hiring on it says more than the first publish date.
    posted_at: iso(j.lastActivelyHiringAt) ?? iso(j.publishedAt),
    salary: money(range.start, range.end, "IDR", "mo"),
    tags: skills,
    query,
  };
}

export function mapTechInAsia(j: Rec, query: string): SourceJob | null {
  const id = str(j.id);
  const title = str(j.title);
  if (!id || !title || (j.status && str(j.status) !== "published")) return null;
  const city = rec(j.city);
  // The list holds every country, whatever country the request names.
  const country = str(rec(city.country).name);
  if (country && country !== "Indonesia") return null;
  // The page shows the years asked in its header, not in the ad text.
  const [from, to] = [Number(j.experience_min) || 0, Number(j.experience_max) || 0];
  const years = from ? `<p>Experience: ${to > from ? `${from}–${to}` : `${from}+`} years</p>` : "";
  const html = `${years}${str(j.description)}`;
  return {
    source: "techinasia",
    external_id: id,
    url: `https://www.techinasia.com/jobs/${id}`,
    title,
    company: str(rec(j.company).name),
    company_logo: str(rec(j.company).avatar) || null,
    location: [str(city.name), country, j.is_remote === true ? "Remote" : str(j.work_arrangement)].filter(Boolean).join(" · "),
    employment_type: str(rec(j.job_type).name) || null,
    description_html: html,
    description_text: htmlToText(html),
    posted_at: iso(j.published_at),
    salary: j.is_salary_visible ? money(j.salary_min, j.salary_max, str(rec(j.currency).currency_code) || "IDR", /year|annual/i.test(str(j.period)) ? "yr" : /hour/i.test(str(j.period)) ? "hr" : "mo") : null,
    tags: list(j.job_skills).map((s) => str(s.name)).filter(Boolean),
    query,
  };
}

export function mapKarirhub(j: Rec, query: string): SourceJob | null {
  const id = str(j.id);
  const title = str(j.title);
  // The search also returns ads whose last day has passed, most of them, and in no date order.
  if (!id || !title || (Number(j.expires_at) > 0 && Number(j.expires_at) * 1000 < Date.now())) return null;
  const skills = (Array.isArray(j.skills) ? j.skills : []).map((s) => (typeof s === "string" ? s : str(rec(s).name))).filter(Boolean);
  const teaser = [str(j.job_function_name) && `Function: ${str(j.job_function_name)}`, str(j.industry_name) && `Industry: ${str(j.industry_name)}`, skills.length ? `Skills: ${skills.join(", ")}` : "", "Full description on the posting page."].filter(Boolean).join("\n");
  return {
    source: "karirhub",
    external_id: id,
    url: str(j.platform_link) || `https://karirhub.kemnaker.go.id/lowongan-dalam-negeri/lowongan/${id}`,
    title,
    company: str(j.company_name),
    company_logo: str(j.company_logo_uri) || null,
    location: [str(j.city_name), "Indonesia"].filter(Boolean).join(" · "),
    employment_type: str(j.job_type_name) || null,
    description_html: para(teaser),
    description_text: teaser,
    posted_at: iso(j.published_at),
    salary: j.show_salary ? money(j.min_salary_amount, j.max_salary_amount, str(j.min_salary_currency) || "IDR", "mo") : null,
    tags: skills,
    query,
  };
}

export function mapMyCareersFuture(j: Rec, query: string): SourceJob | null {
  const meta = rec(j.metadata);
  const id = str(meta.jobPostId) || str(j.uuid);
  const title = str(j.title);
  if (!id || !title) return null;
  const salary = rec(j.salary);
  const skills = list(j.skills).map((s) => str(s.skill)).filter(Boolean);
  const html = str(j.description);
  const teaser = skills.length ? `Skills: ${skills.join(", ")}` : "";
  return {
    source: "mycareersfuture",
    external_id: id,
    url: str(meta.jobDetailsUrl) || `https://www.mycareersfuture.gov.sg/job/${str(j.uuid)}`,
    title,
    company: str(rec(j.postedCompany).name) || str(rec(j.hiringCompany).name),
    company_logo: str(rec(j.postedCompany).logoUploadPath) || null,
    location: "Singapore",
    employment_type: list(j.employmentTypes).map((t) => str(t.employmentType)).join(", ") || null,
    description_html: html || para(teaser),
    description_text: html ? htmlToText(html) : teaser,
    posted_at: iso(meta.newPostingDate),
    salary: money(salary.minimum, salary.maximum, "SGD", str(rec(salary.type).salaryType).toLowerCase().startsWith("month") ? "mo" : ""),
    tags: skills,
    query,
  };
}

type Board = keyof ExtraSourcesConfig["boards"];

const TIA_PAGES = 4;

/** `anyKeyword`: the site ignores the keyword and gives its whole list, so one search does for all of them. */
const BOARDS: Record<Board, { label: string; anyKeyword?: boolean; search: (kw: string) => Promise<SourceJob[]> }> = {
  dealls: {
    label: "Dealls",
    search: async (kw) => {
      const data = rec(await getJson(`https://api.sejutacita.id/v1/explore-job/job?page=1&limit=30&search=${encodeURIComponent(kw)}&sortParam=publishedAt&sortBy=desc&published=true&status=active`));
      return jobsIn(rec(data.data).docs).map((j) => mapDealls(j, `Dealls: ${kw}`)).filter((j): j is SourceJob => !!j);
    },
  },
  techinasia: {
    label: "Tech in Asia",
    anyKeyword: true,
    // Newest first: read on until the ads are more than a month old. The titles are matched with your keywords later.
    search: async () => {
      const found: Rec[] = [];
      for (let page = 1; page <= TIA_PAGES; page++) {
        const data = rec(await getJson(`https://www.techinasia.com/api/2.0/job-postings?page=${page}&per_page=100`));
        const jobs = jobsIn(data.data);
        found.push(...jobs);
        const last = iso(jobs.at(-1)?.published_at);
        if (!data.next_page_url || !last || Date.now() - Date.parse(last) > 31 * 86_400_000) break;
        await sleep(600);
      }
      return found.map((j) => mapTechInAsia(j, "Tech in Asia")).filter((j): j is SourceJob => !!j);
    },
  },
  karirhub: {
    label: "Karirhub",
    search: async (kw) => {
      const data = rec(await getJson(`https://api.kemnaker.go.id/karirhub/catalogue/v1/industrial-vacancies?page=1&limit=100&keyword=${encodeURIComponent(kw)}`));
      const ads = jobsIn(data.data);
      const newest = Math.max(0, ...ads.map((j) => Number(j.published_at) || 0)) * 1000;
      // Since November 2026 the site shows its ads from another list, and this one gets no new ones.
      if (newest && Date.now() - newest > 30 * 86_400_000) throw new Error(`the newest ad is from ${new Date(newest).toISOString().slice(0, 10)}; Karirhub may no longer update this list`);
      return ads.map((j) => mapKarirhub(j, `Karirhub: ${kw}`)).filter((j): j is SourceJob => !!j);
    },
  },
  mycareersfuture: {
    label: "MyCareersFuture",
    search: async (kw) => {
      const data = rec(await getJson("https://api.mycareersfuture.gov.sg/v2/search?limit=30&page=0", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ search: kw, sortBy: ["new_posting_date"] }),
      }));
      return jobsIn(data.results).map((j) => mapMyCareersFuture(j, `MyCareersFuture: ${kw}`)).filter((j): j is SourceJob => !!j);
    },
  },
};

export async function fetchBoards(cfg: ExtraSourcesConfig["boards"], keywords: string[], progress: (m: string) => void, errors: string[]): Promise<SourceJob[]> {
  const out: SourceJob[] = [];
  for (const board of Object.keys(BOARDS) as Board[]) {
    if (!cfg[board]) continue;
    const { label, search, anyKeyword } = BOARDS[board];
    let failures = 0;
    for (const kw of anyKeyword ? keywords.slice(0, 1) : keywords) {
      progress(anyKeyword ? label : `${label} — "${kw}"`);
      try {
        out.push(...(await search(kw)));
        failures = 0;
      } catch (e) {
        errors.push(`${anyKeyword ? label : `${label} "${kw}"`}: ${(e as Error).message.slice(0, 160)}`);
        // A board that refuses two keywords in a row refuses the rest: stop asking.
        if (++failures >= 2) break;
        continue;
      }
      await sleep(600);
    }
  }
  return out;
}
