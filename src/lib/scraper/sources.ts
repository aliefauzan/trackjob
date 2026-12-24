import { usableLogo } from "../company-logo";
import { execFile } from "node:child_process";
import { type ExtraSource, type ExtraSourcesConfig, type SearchConfig } from "../config";
import type { NodeId } from "../hunt/types";
import { openChrome } from "./chrome";
import { agoToTimestamp, htmlToText } from "./linkedin";
import { isClosedPage, isListPage, webJobFields } from "./web-job";

/**
 * Extra job sources beyond LinkedIn and the remote boards.
 *
 * - Kalibrr, JobStreet: public search APIs (free, no login), one request per keyword.
 * - Glints: its API sits behind a firewall, so the search page is rendered by
 *   the Firecrawl CLI (1 credit per keyword) and parsed from markdown.
 * - Threads + free-form web searches: Firecrawl web search, past week (2 credits per 10 results).
 * - agent-reach `web search` (Exa): free, no login. Social channels (X, Reddit)
 *   are left out on purpose: agent-reach needs a burner-account login for those.
 *
 * The CLIs use their own stored login, the same way TrackJob uses the Claude CLI.
 */

export const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

export interface SourceJob {
  source: ExtraSource;
  external_id: string;
  url: string;
  title: string;
  company: string;
  company_logo: string | null;
  location: string;
  employment_type: string | null;
  description_html: string;
  description_text: string;
  posted_at: string | null;
  salary: string | null;
  tags: string[];
  /** The search that found it, shown in Settings → per-query stats. */
  query: string;
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v));
const iso = (v: unknown) => {
  if (!v) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
export const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url: string): Promise<unknown> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${new URL(url).host}`);
  return res.json();
}

/** Run a CLI and return stdout. Rejects with the CLI's own error text. */
export function runCli(cmd: string, args: string[], timeoutMs = 120_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, NO_COLOR: "1" } }, (err, stdout, stderr) => {
      if (err) {
        const msg = (stderr || err.message).replace(/\x1b\[[0-9;]*m/g, "").trim().split("\n").slice(-3).join(" ");
        reject(new Error((err as NodeJS.ErrnoException).code === "ENOENT" ? `${cmd} not found (install it or set its path in Settings)` : msg));
      } else resolve(stdout);
    });
  });
}

/** CLIs sometimes print a status line before the JSON: parse from the first "{". */
export function parseCliJson(stdout: string): unknown {
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error(`no JSON in output: ${stdout.slice(0, 120)}`);
  return JSON.parse(stdout.slice(start, end + 1));
}

// --- Kalibrr ----------------------------------------------------------------

const INTERVAL: Record<string, string> = { monthly: "mo", month: "mo", yearly: "yr", annually: "yr", year: "yr", hourly: "hr", daily: "day" };

export function mapKalibrr(j: Record<string, unknown>, query: string): SourceJob | null {
  const company = (j.company ?? {}) as Record<string, unknown>;
  const loc = ((j.google_location as Record<string, unknown> | null)?.address_components ?? {}) as Record<string, unknown>;
  const country = str(loc.country);
  // The same API serves the Philippines.
  if (country && country !== "Indonesia") return null;
  const id = str(j.id);
  const title = str(j.name);
  if (!id || !title) return null;
  const place = [str(loc.city), str(loc.region)].filter(Boolean).join(", ") || "Indonesia";
  const location = j.is_work_from_home ? `Remote · ${place}` : j.is_hybrid ? `${place} (hybrid)` : place;
  const html = `${str(j.description)}${j.qualifications ? `<h3>Qualifications</h3>${str(j.qualifications)}` : ""}`;
  const min = Number(j.base_salary) || 0;
  const max = Number(j.maximum_salary) || 0;
  const per = INTERVAL[str(j.salary_interval).toLowerCase()] ?? "mo";
  const cur = str(j.salary_currency) || "IDR";
  const f = (x: number) => x.toLocaleString("en-US");
  const salary = j.salary_shown && (min || max) ? `${min ? "" : "Up to "}${cur} ${min && max && min !== max ? `${f(min)}–${f(max)}` : f(min || max)}/${per}` : null;
  return {
    source: "kalibrr",
    external_id: id,
    url: `https://www.kalibrr.com/c/${str(company.code)}/jobs/${id}/${str(j.slug)}`,
    title,
    company: str(j.company_name) || str(company.name),
    company_logo: str(company.logo_small) || null,
    location,
    employment_type: str(j.tenure) || null,
    description_html: html,
    description_text: htmlToText(html),
    posted_at: iso(j.activation_date ?? j.created_at),
    salary,
    tags: j.is_open_to_fresh_grads ? ["fresh graduate"] : [],
    query,
  };
}

async function kalibrr(keywords: string[], progress: (m: string) => void): Promise<SourceJob[]> {
  const out: SourceJob[] = [];
  for (const [i, kw] of keywords.entries()) {
    progress(`Kalibrr — "${kw}"`);
    if (i) await sleep(800);
    const data = (await fetchJson(`https://www.kalibrr.com/kjs/job_board/search?limit=30&offset=0&sort_field=activation_date&sort_direction=desc&text=${encodeURIComponent(kw)}`)) as { jobs?: Record<string, unknown>[] };
    if (!Array.isArray(data.jobs)) throw new Error("the answer has no list of jobs (the site may have changed)");
    for (const j of data.jobs) {
      const job = mapKalibrr(j, `Kalibrr: ${kw}`);
      if (job) out.push(job);
    }
  }
  return out;
}

// --- JobStreet (SEEK) ---------------------------------------------------------

const JS_DAYS: Record<SearchConfig["postedWithin"], string> = { day: "1", week: "7", month: "31", any: "" };

export function mapJobStreet(j: Record<string, unknown>, query: string): SourceJob | null {
  const id = str(j.id);
  const title = str(j.title);
  if (!id || !title) return null;
  const locs = Array.isArray(j.locations) ? (j.locations as Record<string, unknown>[]) : [];
  const arrangements = ((j.workArrangements as { data?: { label?: { text?: string } }[] } | undefined)?.data ?? []).map((a) => str(a.label?.text)).filter(Boolean);
  const place = str(locs[0]?.label) || "Indonesia";
  const remote = arrangements.some((a) => /remote/i.test(a));
  const location = remote ? `Remote · ${place}` : arrangements.length ? `${place} (${arrangements.join(", ").toLowerCase()})` : place;
  const bullets = Array.isArray(j.bulletPoints) ? (j.bulletPoints as unknown[]).map(str).filter(Boolean) : [];
  const teaser = str(j.teaser);
  const html = `${teaser ? `<p>${escapeHtml(teaser)}</p>` : ""}${bullets.length ? `<ul>${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>` : ""}`;
  const workTypes = Array.isArray(j.workTypes) ? (j.workTypes as unknown[]).map(str) : [];
  const employer = (j.employer ?? {}) as Record<string, unknown>;
  const advertiser = (j.advertiser ?? {}) as Record<string, unknown>;
  return {
    source: "jobstreet",
    external_id: id,
    url: `https://id.jobstreet.com/job/${id}`,
    title,
    company: str(j.companyName) || str(employer.name) || str(advertiser.description),
    company_logo: usableLogo(str(((j.branding ?? {}) as Record<string, unknown>).serpLogoUrl)),
    location,
    employment_type: workTypes[0] || null,
    description_html: html,
    // Search results carry a short teaser only; the full ad page is behind a bot wall.
    description_text: [teaser, ...bullets.map((b) => `• ${b}`)].filter(Boolean).join("\n"),
    posted_at: iso(j.listingDate),
    salary: str(j.salaryLabel) || null,
    tags: arrangements,
    query,
  };
}

/** One JobStreet search card as read from the rendered page. */
export interface JobStreetCard {
  id: string;
  title: string;
  company: string;
  locations: string[];
  /** "(Jarak jauh)" or "(Hibrid)" next to the place; "" = at the office. */
  arrangement?: string;
  salary: string;
  teaser: string;
  bullets: string[];
  /** Relative date in Indonesian, e.g. "2 menit yang lalu", "3 hari yang lalu", "30+ hari yang lalu". */
  ago: string;
  /** Only some advertisers have one. */
  logo?: string | null;
}

const JS_UNIT_MS: Record<string, number> = { menit: 60e3, jam: 3600e3, hari: 86400e3, minggu: 7 * 86400e3, bulan: 30 * 86400e3 };

/** "3 hari yang lalu" -> ISO time 3 days ago. English "3d ago" / "5h ago" work too. */
export function jobStreetAgo(ago: string, now = Date.now()): string | null {
  const t = ago.trim().toLowerCase();
  if (/^(baru( saja)?|hari ini|just now|today|new)$/.test(t)) return new Date(now).toISOString();
  if (/^(kemarin|yesterday)$/.test(t)) return new Date(now - 86400e3).toISOString();
  // "3 hari yang lalu", "2 hours ago", "baru saja"…: the shared parser knows the long forms.
  const long = agoToTimestamp(ago, new Date(now));
  if (long) return long;
  const id = /(\d+)\+?\s*(menit|jam|hari|minggu|bulan)/i.exec(ago);
  if (id) return new Date(now - Number(id[1]) * JS_UNIT_MS[id[2].toLowerCase()]).toISOString();
  const en = /(\d+)\+?\s*(m|h|d)\b/i.exec(ago);
  if (en) return new Date(now - Number(en[1]) * { m: 60e3, h: 3600e3, d: 86400e3 }[en[2].toLowerCase() as "m" | "h" | "d"]).toISOString();
  return null;
}

/** "(Jarak jauh)", "(Hibrid)", "Bandung, West Java (Remote)": how JobStreet writes the work arrangement. */
export function jobStreetMode(text: string): "remote" | "hybrid" | null {
  return /jarak jauh|remote/i.test(text) ? "remote" : /hibrid|hybrid/i.test(text) ? "hybrid" : null;
}

export const withMode = (place: string, mode: "remote" | "hybrid" | null) => (mode === "remote" ? `Remote · ${place}` : mode && !/hybrid/i.test(place) ? `${place} (${mode})` : place);

export function mapJobStreetCard(c: JobStreetCard, query: string, now = Date.now()): SourceJob | null {
  if (!c.id || !c.title) return null;
  const place = [...new Set(c.locations.map((l) => l.trim()).filter(Boolean))].join(", ") || "Indonesia";
  const mode = jobStreetMode(`${c.arrangement ?? ""} ${place}`);
  const remote = mode === "remote";
  const html = `${c.teaser ? `<p>${escapeHtml(c.teaser)}</p>` : ""}${c.bullets.length ? `<ul>${c.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>` : ""}`;
  return {
    source: "jobstreet",
    external_id: c.id,
    url: `https://id.jobstreet.com/job/${c.id}`,
    title: c.title,
    company: c.company,
    company_logo: usableLogo(c.logo),
    location: withMode(place, mode),
    employment_type: null,
    description_html: html,
    description_text: [c.teaser, ...c.bullets.map((b) => `• ${b}`)].filter(Boolean).join("\n"),
    posted_at: jobStreetAgo(c.ago, now),
    salary: c.salary || null,
    tags: remote ? ["Remote"] : [],
    query,
  };
}

/** Runs inside the JobStreet page; a plain string for the same reason as READ_GLINTS_CARDS. */
const READ_JOBSTREET_CARDS = `(() => {
  const text = (el) => ((el && el.textContent) || "").trim();
  return Array.from(document.querySelectorAll("article[data-job-id]")).map((a) => {
    const one = (k) => text(a.querySelector('[data-automation="' + k + '"]'));
    return {
      id: a.getAttribute("data-job-id") || "",
      title: one("jobTitle"),
      company: one("jobCompany"),
      locations: Array.from(a.querySelectorAll('[data-automation="jobLocation"]')).map(text),
      arrangement: text(a.querySelector('[data-testid="work-arrangement"]')),
      salary: one("jobSalary"),
      teaser: one("jobShortDescription"),
      bullets: Array.from(a.querySelectorAll("ul li")).map(text).filter(Boolean),
      ago: one("jobListingDate"),
      logo: ((a.querySelector('img[src*="branding-gateway"]') || {}).src) || null,
    };
  });
})()`;

/** Every page refused means the site is blocking us, and no job on any page that it has changed: report it instead of "0 new jobs". */
export function checkSearchPages(keywords: string[], blocked: string[], read: number) {
  if (keywords.length && blocked.length === keywords.length) throw new Error(`search pages refused: ${blocked.slice(0, 3).join(", ")}`);
  // One keyword can have no jobs this week; several without a single one is not believable.
  if (!read && keywords.length - blocked.length >= 3) throw new Error(`no job on any of ${keywords.length} search pages (the site may have changed)`);
}

/** JobStreet's search API answers 403 to scripts; the search page in headless Chrome still works. */
async function jobstreetBrowser(keywords: string[], window: SearchConfig["postedWithin"], progress: (m: string) => void): Promise<SourceJob[]> {
  const browser = await openChrome();
  const out: SourceJob[] = [];
  const blocked: string[] = [];
  let read = 0;
  try {
    const page = await browser.newPage({ userAgent: UA, locale: "id-ID" });
    for (const kw of keywords) {
      progress(`JobStreet (browser) — "${kw}"`);
      const slug = kw.trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
      const params = new URLSearchParams({ sortmode: "ListedDate" });
      if (JS_DAYS[window]) params.set("daterange", JS_DAYS[window]);
      const res = await page.goto(`https://id.jobstreet.com/id/${encodeURIComponent(slug)}-jobs?${params}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      if (!res || res.status() >= 400) {
        blocked.push(`"${kw}" HTTP ${res?.status() ?? "no response"}`);
        continue;
      }
      await page.waitForSelector("article[data-job-id]", { timeout: 20_000, state: "attached" }).catch(() => null);
      const cards = (await page.evaluate(READ_JOBSTREET_CARDS)) as JobStreetCard[];
      read += cards.length;
      for (const c of cards) {
        const job = mapJobStreetCard(c, `JobStreet: ${kw}`);
        if (job) out.push(job);
      }
      await sleep(1500);
    }
  } finally {
    await browser.close();
  }
  checkSearchPages(keywords, blocked, read);
  if (blocked.length) progress(`JobStreet (browser): ${blocked.length} pages refused (${blocked.slice(0, 3).join(", ")})`);
  return out;
}

async function jobstreet(keywords: string[], window: SearchConfig["postedWithin"], progress: (m: string) => void): Promise<SourceJob[]> {
  try {
    return await jobstreetApi(keywords, window, progress);
  } catch (e) {
    if (!/HTTP 403/.test((e as Error).message)) throw e;
    progress("JobStreet API refused (403); using the search page in headless Chrome");
    return jobstreetBrowser(keywords, window, progress);
  }
}

async function jobstreetApi(keywords: string[], window: SearchConfig["postedWithin"], progress: (m: string) => void): Promise<SourceJob[]> {
  const out: SourceJob[] = [];
  for (const [i, kw] of keywords.entries()) {
    progress(`JobStreet — "${kw}"`);
    if (i) await sleep(800);
    const params = new URLSearchParams({ siteKey: "ID-Main", sourcesystem: "houston", page: "1", pageSize: "30", keywords: kw, locale: "en-ID", sortmode: "ListedDate" });
    if (JS_DAYS[window]) params.set("daterange", JS_DAYS[window]);
    const data = (await fetchJson(`https://id.jobstreet.com/api/jobsearch/v5/search?${params}`)) as { data?: Record<string, unknown>[] };
    for (const j of data.data ?? []) {
      const job = mapJobStreet(j, `JobStreet: ${kw}`);
      if (job) out.push(job);
    }
  }
  return out;
}

// --- Glints (Firecrawl-rendered search page) ---------------------------------

const MD_LINK = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;

/** Parse a Glints search page (Firecrawl markdown). Each job starts with "## [Title](url)". */
export function parseGlintsMarkdown(md: string, query: string): SourceJob[] {
  const out: SourceJob[] = [];
  const blocks = md.split(/\n(?=## \[)/).slice(1);
  for (const block of blocks) {
    const head = /^## \[([^\]]+)\]\((https:\/\/glints\.com\/[^)\s]*\/opportunities\/jobs\/[^)\s]+)\)/.exec(block);
    if (!head) continue;
    const url = head[2].split("?")[0];
    const id = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/.exec(url)?.[1] ?? url;
    const links = [...block.matchAll(MD_LINK)].slice(1);
    const company = links.find(([, , href]) => /\/companies\//.test(href))?.[1] ?? "";
    const places = links.filter(([, , href]) => /\/job-location\//.test(href)).map(([, text]) => text);
    const logo = /!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/.exec(block)?.[1] ?? null;
    const lines = block
      .split("\n")
      .slice(1)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("![") && !l.startsWith("[") && !/^\+\d+$/.test(l));
    const salary = lines.find((l) => /^(rp|idr|usd|\$)/i.test(l)) ?? null;
    const tags = lines.filter((l) => l !== salary && l.length < 40 && !/premium employer/i.test(l));
    const remote = tags.some((t) => /remote|wfh/i.test(t));
    const hybrid = tags.some((t) => /hybrid/i.test(t));
    const place = places.join(", ") || "Indonesia";
    const text = [...tags, salary ? `Salary: ${salary}` : ""].filter(Boolean).join("\n");
    out.push({
      source: "glints",
      external_id: id,
      url,
      title: head[1].trim(),
      company,
      company_logo: logo,
      location: remote ? `Remote · ${place}` : hybrid ? `${place} (hybrid)` : place,
      employment_type: tags.find((t) => /full-time|contract|internship|freelance|part-time/i.test(t)) ?? null,
      description_html: `<ul>${tags.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>`,
      description_text: text,
      posted_at: null,
      salary: salary ? salary.replace(/Mio\b/i, " jt") : null,
      tags,
      query,
    });
  }
  return out;
}

// --- Glints (headless Chrome, free) ------------------------------------------

/** One job card as read from the rendered Glints page. */
export interface GlintsCard {
  href: string;
  title: string;
  company: string;
  places: string[];
  logo: string | null;
  /** Card text, one line per row: salary, job type, experience, "Updated 3 hours ago", … */
  lines: string[];
}

export function mapGlintsCard(c: GlintsCard, query: string, now = new Date()): SourceJob | null {
  const url = c.href.split("?")[0];
  const id = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/.exec(url)?.[1];
  if (!id || !c.title) return null;
  const skip = new Set([c.title, c.company, ...c.places, c.places.join(", ")]);
  const lines = c.lines.map((l) => l.trim()).filter((l) => l && !skip.has(l));
  const updated = lines.find((l) => /\bago\b/i.test(l)) ?? null;
  const salary = lines.find((l) => /^(rp|idr|usd|\$)/i.test(l)) ?? null;
  const tags = lines.filter((l) => l !== salary && l !== updated && l.length < 40 && !/premium employer|^\+\d+$/i.test(l));
  const remote = tags.some((t) => /remote|wfh/i.test(t));
  const hybrid = tags.some((t) => /hybrid/i.test(t));
  const place = c.places.join(", ") || "Indonesia";
  return {
    source: "glints",
    external_id: id,
    url,
    title: c.title,
    company: c.company,
    company_logo: usableLogo(c.logo),
    location: remote ? `Remote · ${place}` : hybrid ? `${place} (hybrid)` : place,
    employment_type: tags.find((t) => /full-time|contract|internship|freelance|part-time/i.test(t)) ?? null,
    description_html: `<ul>${tags.map((t) => `<li>${escapeHtml(t)}</li>`).join("")}</ul>`,
    description_text: [...tags, salary ? `Salary: ${salary}` : ""].filter(Boolean).join("\n"),
    // Glints shows when the posting was last updated: the closest thing to a date it gives.
    posted_at: updated ? agoToTimestamp(updated, now) : null,
    salary: salary ? salary.replace(/Mio\b/i, " jt") : null,
    tags,
    query,
  };
}

/**
 * Runs inside the Glints page. A plain string, not a function: tsx/esbuild would
 * add helpers (__name) to a function body that do not exist in the browser.
 */
const READ_GLINTS_CARDS = `(() => {
  const isJob = (h) => /[0-9a-f]{8}-[0-9a-f]{4}-/.test(h);
  const clean = (h) => h.split("?")[0];
  const jobsIn = (el) => new Set(Array.from(el.querySelectorAll('a[href*="/opportunities/jobs/"]')).map((x) => clean(x.href)).filter(isJob)).size;
  const found = [];
  const seen = new Set();
  for (const a of document.querySelectorAll('a[href*="/opportunities/jobs/"]')) {
    const href = clean(a.href);
    const title = (a.textContent || "").trim();
    if (!isJob(href) || !title || seen.has(href)) continue;
    // The whole card: the largest ancestor that still holds only this one job.
    let card = a;
    while (card.parentElement && jobsIn(card.parentElement) <= 1) card = card.parentElement;
    seen.add(href);
    found.push({
      href,
      title,
      company: ((card.querySelector('a[href*="/companies/"]') || {}).textContent || "").trim(),
      places: Array.from(card.querySelectorAll('a[href*="/job-location/"]')).map((x) => (x.textContent || "").trim()),
      logo: (card.querySelector("img") && card.querySelector("img").getAttribute("src")) || null,
      lines: card.innerText.split("\\n"),
    });
  }
  return found;
})()`;

async function glintsBrowser(keywords: string[], progress: (m: string) => void): Promise<SourceJob[]> {
  // Installed Chrome first: Glints' firewall lets it through, and it needs no Playwright download.
  const browser = await openChrome();
  const out: SourceJob[] = [];
  const blocked: string[] = [];
  let read = 0;
  try {
    const page = await browser.newPage({ userAgent: UA, locale: "en-US" });
    for (const kw of keywords) {
      progress(`Glints (browser) — "${kw}"`);
      const url = `https://glints.com/id/en/opportunities/jobs/explore?keyword=${encodeURIComponent(kw)}&country=ID&locationName=All+Cities%2FProvinces&sortBy=LATEST`;
      const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
      if (!res || res.status() >= 400) {
        blocked.push(`"${kw}" HTTP ${res?.status() ?? "no response"}`);
        continue;
      }
      await page.waitForSelector('a[href*="/opportunities/jobs/"]', { timeout: 30_000, state: "attached" }).catch(() => null);
      await page.waitForTimeout(1500);
      const cards = (await page.evaluate(READ_GLINTS_CARDS)) as GlintsCard[];
      read += cards.length;
      for (const c of cards) {
        const job = mapGlintsCard(c, `Glints: ${kw}`);
        if (job) out.push(job);
      }
      await sleep(1500);
    }
  } finally {
    await browser.close();
  }
  checkSearchPages(keywords, blocked, read);
  if (blocked.length) progress(`Glints (browser): ${blocked.length} pages refused (${blocked.slice(0, 3).join(", ")})`);
  return out;
}

// --- Firecrawl web search (Threads, free-form) -------------------------------

interface WebResult {
  url: string;
  title: string;
  description: string;
}

const ROLE = /engineer|developer|programmer|intern\b|internship|analyst|scientist|designer|devops|\bsre\b|architect|administrator|specialist|\blead\b|manager/i;

/** "Junior Backend Engineer — PT Neural (Official) | JobLens" → title + company; host as fallback. */
export function splitTitle(raw: string, url: string): { title: string; company: string } {
  const host = (() => {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  })();
  // "Site name : Site | Role" puts the role last: keep the segment that names a role.
  const parts = raw.split(/\s+[|·]\s+/).map((p) => p.trim()).filter(Boolean);
  const clean = parts.find((p) => ROLE.test(p)) ?? parts[0] ?? "";
  const at = /^(.+?)\s+(?:at|@)\s+(.+)$/i.exec(clean);
  if (at) return { title: at[1].trim(), company: at[2].trim() };
  // "Company - Role" and "Role - Company" both occur: the part that names a role is the title.
  const dash = clean.split(/\s+[—–:-]\s+/).map((p) => p.trim());
  if (dash.length >= 2) {
    const i = Math.max(0, dash.findIndex((p) => ROLE.test(p)));
    return { title: dash[i], company: dash.filter((_, j) => j !== i).join(" - ") };
  }
  const hiring = /^(.+?)\s+is hiring(?: an?)?\s+(.+)$/i.exec(clean);
  if (hiring) return { title: hiring[2].trim(), company: hiring[1].trim() };
  return { title: clean, company: host };
}

const urlKey = (u: string) => u.split(/[?#]/)[0].replace(/\/$/, "");

/** Field labels a post's next line starts with, glued onto the first line when line breaks are lost. */
const TRAILING_LABEL = /\s*[-–|:]?\s*\b(location|lokasi|salary|gaji|requirements?|kualifikasi|persyaratan|job ?description|deskripsi|responsibilities|type|tipe|work ?type|apply)\s*:?\s*$/i;

/** "Hiring: Backend Software Developer Location" -> "Hiring: Backend Software Developer". */
export function postTitle(line: string): string {
  const t = line.replace(TRAILING_LABEL, "").trim();
  return t || line.trim();
}

const POST_ROLE = /engineers?\b|engineering intern|developer|programmer|devops|\bsre\b|full-?\s?stack|back-?end|front-?end|data (analyst|scientist)|\bqa\b|\bit (support|staff)/i;
const ROLE_LABEL = /^(?:open |job )?(?:positions?|roles?|posisi|job title)\s*:\s*/i;

/**
 * The line of a post that names the job, for posts that open with a greeting ("hi, tech job seekers! ♡",
 * "🚀 WE'RE HIRING!"). The opening line stays when it names a role itself, or when no line does.
 */
export function postHeadline(opening: string, text: string): string {
  if (POST_ROLE.test(opening) && !/https?:/i.test(opening)) return opening;
  // NFKC turns styled letters ("𝗥𝗼𝗹𝗲") into plain ones; leading emoji and bullets go.
  const lead = (l: string) => l.replace(/^[^\p{L}\p{N}(]+/u, "").replace(/[*\s]+$/, "");
  const lines = text.split("\n").map((l) => lead(l.normalize("NFKC")));
  const named = lines.filter((l) => l.length <= 140 && POST_ROLE.test(l) && !/https?:|#\w+ #/i.test(l));
  const best = named.find((l) => ROLE_LABEL.test(l)) ?? named[0];
  return best ? lead(best.replace(ROLE_LABEL, "")) : opening;
}

export function mapThreads(r: WebResult, query: string): SourceJob | null {
  const m = /threads\.(?:com|net)\/@([^/]+)\/post\/([^/?#]+)/.exec(r.url);
  if (!m) return null;
  const text = [r.title, r.description].filter(Boolean).join("\n");
  const firstLine = r.title.split("\n").map((l) => l.trim()).find(Boolean) ?? "";
  return {
    source: "threads",
    external_id: m[2],
    url: urlKey(r.url),
    title: postHeadline(postTitle(firstLine), text).slice(0, 140) || "Threads post",
    company: `@${m[1]}`,
    company_logo: null,
    location: "See post",
    employment_type: null,
    description_html: `<p>${escapeHtml(text)}</p>`,
    description_text: text,
    posted_at: threadsPostedAt(m[2]),
    salary: null,
    tags: [],
    query,
  };
}

/** Letters of scripts and accents that mean the post is not in Indonesian or English. */
const FOREIGN = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f\u0400-\u04ff]|[ạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹđ]|\b(vaga|desenvolvedor|engenheiro|vacante|empleo|việc làm)\b/i;
const TECH_ROLE = /engineer|developer|programmer|devops|\bsre\b|software|back-?end|front-?end|full-?stack|mobile|\bios\b|android|cloud|data (analyst|scientist)|machine learning|\bai\b|\bit (support|staff|infrastructure)/i;
const HIRING = /hiring|lowongan|\bloker\b|vacan|open position|dibuka|rekrut|recruit|join (our|the) team|we are looking|kami (sedang )?mencari|job opening|apply|looking for talented|membuka kesempatan|applications? for [^.\n]{0,60} (is|are) open/i;

/**
 * Is this Threads post a job ad worth keeping? It must be in Indonesian or
 * English, say it is hiring, and name a tech role. Bots' answers (@meta.ai) are not ads.
 */
export function isThreadsJobPost(job: { title?: string; company: string; description_text: string | null }): string | null {
  const text = job.description_text ?? "";
  if (/^@meta\.ai$/i.test(job.company)) return "Threads: AI answer, not a job post";
  if (FOREIGN.test(text)) return "Threads: not in Indonesian or English";
  if (!HIRING.test(text)) return "Threads: not a hiring post";
  if (!TECH_ROLE.test(`${job.title ?? ""}\n${text}`)) return "Threads: no tech role named";
  return null;
}

const SHORTCODE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** Instagram-style IDs keep milliseconds since this moment in their top bits. */
const META_EPOCH_MS = BigInt(1_314_220_021_721);

/**
 * A Threads post's shortcode ("DarHc9OD91L") encodes its media ID, and the ID's
 * top bits are the creation time: this gives the post date without opening it.
 */
export function threadsPostedAt(shortcode: string): string | null {
  let id = BigInt(0);
  for (const ch of shortcode) {
    const i = SHORTCODE.indexOf(ch);
    if (i < 0) return null;
    id = id * BigInt(64) + BigInt(i);
  }
  const ms = Number((id >> BigInt(23)) + META_EPOCH_MS);
  // Sanity check: Threads launched in July 2023.
  if (ms < Date.UTC(2023, 6, 1) || ms > Date.now() + 86_400_000) return null;
  return new Date(ms).toISOString();
}

/** Sites with the same few roles under the name of many large employers, in towns where those have no such office. */
const UNTRUSTED = /(^|\.)(hine-crull-cared-exiler\.com)$/i;
/** Hosts that already have their own source: their results would only be duplicates. */
const COVERED = /(^|\.)(linkedin\.com|glints\.com|jobstreet\.com|kalibrr\.com|kalibrr\.id|remotive\.com|remoteok\.com|himalayas\.app|weworkremotely\.com|techinasia\.com|dealls\.com|google\.com)$/;

/**
 * Some pages come back from web search as their schema.org JobPosting JSON instead of text
 * (```json {"@type":"JobPosting",…}```). Read the posting's own fields from it.
 */
export function jobPostingFromText(text: string): { title: string; company: string; html: string; postedAt: string | null; location: string } | null {
  if (!/"@type"\s*:\s*"JobPosting"/.test(text)) return null;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1) return null;
  let data: unknown;
  try {
    if (end <= start) throw new Error("no closing brace");
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    // Cut off mid-way (search results are capped): read the fields one by one.
    const field = (re: RegExp) => {
      const m = re.exec(text);
      if (!m) return "";
      try {
        return JSON.parse(`"${m[1].replace(/\\$/, "")}"`) as string;
      } catch {
        return m[1];
      }
    };
    const html = field(/"description"\s*:\s*"((?:[^"\\]|\\.)*)/);
    if (!html) return null;
    const posted = field(/"datePosted"\s*:\s*"([^"]*)"/);
    return {
      title: field(/"title"\s*:\s*"((?:[^"\\]|\\.)*)"/),
      company: field(/"hiringOrganization"\s*:\s*\{[^}]*?"name"\s*:\s*"((?:[^"\\]|\\.)*)"/),
      html,
      postedAt: posted && !Number.isNaN(Date.parse(posted)) ? new Date(posted).toISOString() : null,
      location: field(/"addressLocality"\s*:\s*"((?:[^"\\]|\\.)*)"/),
    };
  }
  const all = (Array.isArray(data) ? data : [data]).flatMap((d) => (d && typeof d === "object" && "@graph" in d ? (d as { "@graph": unknown[] })["@graph"] : [d]));
  const jp = all.find((d) => d && typeof d === "object" && (d as Record<string, unknown>)["@type"] === "JobPosting") as Record<string, unknown> | undefined;
  if (!jp) return null;
  const org = jp.hiringOrganization as Record<string, unknown> | undefined;
  const places = (Array.isArray(jp.jobLocation) ? jp.jobLocation : [jp.jobLocation]).map((l) => {
    const a = ((l as Record<string, unknown> | undefined)?.address ?? {}) as Record<string, unknown>;
    return [a.addressLocality, a.addressRegion, a.addressCountry].map(str).filter(Boolean).join(", ");
  });
  const remote = str(jp.jobLocationType).toUpperCase() === "TELECOMMUTE";
  const place = places.find(Boolean) ?? "";
  const posted = str(jp.datePosted);
  return {
    title: str(jp.title),
    company: str(org?.name),
    html: str(jp.description),
    postedAt: posted && !Number.isNaN(Date.parse(posted)) ? new Date(posted).toISOString() : null,
    location: remote ? `Remote${place ? ` · ${place}` : ""}` : place,
  };
}

export function mapWeb(r: WebResult, source: "firecrawl" | "agentreach", query: string, postedAt: string | null = null): SourceJob | null {
  let host = "";
  try {
    host = new URL(r.url).hostname;
  } catch {
    return null;
  }
  if (COVERED.test(host) || UNTRUSTED.test(host)) return null;
  // Career landing pages and articles name no role: not a posting.
  if (!ROLE.test(r.title) || isListPage(r.title) || isClosedPage(r.description)) return null;
  const split = splitTitle(r.title, r.url);
  if (!split.title) return null;
  const jp = jobPostingFromText(r.description);
  const { title, company, location, postedAt: pagePostedAt } = webJobFields(split, host.replace(/^www\./, ""), jp ? "" : r.description);
  const text = jp ? htmlToText(jp.html).slice(0, 6000) : r.description.slice(0, 6000);
  return {
    source,
    external_id: urlKey(r.url),
    url: urlKey(r.url),
    title: (jp?.title || title).slice(0, 140),
    company: (jp?.company || company).slice(0, 120),
    company_logo: null,
    location: jp?.location || location || "See posting",
    employment_type: null,
    description_html: jp ? jp.html : `<p>${escapeHtml(text).replace(/\n+/g, "</p><p>")}</p>`,
    description_text: text,
    posted_at: jp?.postedAt ?? pagePostedAt ?? postedAt,
    salary: null,
    tags: [],
    query,
  };
}

const TBS: Record<SearchConfig["postedWithin"], string> = { day: "qdr:d", week: "qdr:w", month: "qdr:m", any: "" };

class Budget {
  spent = 0;
  constructor(readonly max: number) {}
  take(n: number) {
    if (this.spent + n > this.max) return false;
    this.spent += n;
    return true;
  }
}

async function firecrawlSearch(cli: string, q: string, limit: number, window: SearchConfig["postedWithin"]): Promise<WebResult[]> {
  const args = ["search", q, "--limit", String(limit), "--country", "ID", "--json"];
  if (TBS[window]) args.push("--tbs", TBS[window]);
  const data = parseCliJson(await runCli(cli, args)) as { data?: { web?: WebResult[] } | WebResult[]; web?: WebResult[] };
  const web = Array.isArray(data.data) ? data.data : (data.data?.web ?? data.web ?? []);
  return web.map((r) => ({ url: str(r.url), title: str(r.title), description: str(r.description) })).filter((r) => r.url);
}

async function firecrawlSources(cfg: ExtraSourcesConfig, keywords: string[], window: SearchConfig["postedWithin"], progress: (m: string) => void, errors: string[]): Promise<SourceJob[]> {
  const fc = cfg.firecrawl;
  const budget = new Budget(fc.maxCreditsPerRun);
  const searchCost = 2 * Math.ceil(fc.resultsPerSearch / 10);
  const out: SourceJob[] = [];
  const over = () => errors.push(`Firecrawl: stopped at the ${fc.maxCreditsPerRun}-credit limit for this run`);

  if (fc.glints) {
    for (const kw of keywords) {
      if (!budget.take(1)) {
        over();
        return out;
      }
      progress(`Glints (Firecrawl) — "${kw}"`);
      const url = `https://glints.com/id/en/opportunities/jobs/explore?keyword=${encodeURIComponent(kw)}&country=ID&locationName=All+Cities%2FProvinces&sortBy=LATEST`;
      try {
        const data = parseCliJson(await runCli(fc.cliPath, ["scrape", url, "--format", "markdown", "--wait-for", "3000", "--json"], 180_000)) as { markdown?: string; data?: { markdown?: string } };
        out.push(...parseGlintsMarkdown(data.markdown ?? data.data?.markdown ?? "", `Glints: ${kw}`));
      } catch (e) {
        errors.push(`Glints "${kw}": ${(e as Error).message.slice(0, 160)}`);
        if (/not found|auth|credit|401|402/i.test((e as Error).message)) return out;
      }
    }
  }

  const searches: { q: string; kind: "threads" | "web"; label: string }[] = [];
  if (fc.threads) for (const kw of keywords) searches.push({ q: `site:threads.com (loker OR lowongan OR hiring) "${kw}"`, kind: "threads", label: `Threads: ${kw}` });
  for (const q of fc.webQueries.map((x) => x.trim()).filter(Boolean)) searches.push({ q, kind: "web", label: `Web: ${q}` });

  for (const s of searches) {
    if (!budget.take(searchCost)) {
      over();
      break;
    }
    progress(`Firecrawl search — ${s.label}`);
    try {
      for (const r of await firecrawlSearch(fc.cliPath, s.q, fc.resultsPerSearch, window)) {
        const job = s.kind === "threads" ? mapThreads(r, s.label) : mapWeb(r, "firecrawl", s.label);
        if (job) out.push(job);
      }
    } catch (e) {
      errors.push(`Firecrawl ${s.label}: ${(e as Error).message.slice(0, 160)}`);
      if (/not found|auth|credit|401|402/i.test((e as Error).message)) break;
    }
  }
  progress(`Firecrawl: ${budget.spent} credit(s) used`);
  return out;
}

// --- Web search (Exa's free hosted MCP, the same one agent-reach uses) ---------

export interface ExaResult {
  title: string;
  url: string;
  published: string | null;
  text: string;
}

/**
 * Split Exa's text reply into results. Each result starts with "Title:" (which
 * can run over several lines for social posts), then "URL:", "Published:",
 * "Author:" and "Highlights:" lines. agent-reach's own parser reads only
 * one-line titles, so it loses the URL of every Threads post.
 */
export function parseExaText(text: string): ExaResult[] {
  const out: ExaResult[] = [];
  for (const block of ("\n" + text).split(/\n(?=Title: )/)) {
    if (!block.startsWith("Title:")) continue;
    const url = /^URL:\s*(\S+)/m.exec(block)?.[1];
    if (!url || !/^https?:\/\//.test(url)) continue;
    const title = block.slice(6, block.search(/^URL:/m)).trim();
    const published = /^Published:\s*(.+)$/m.exec(block)?.[1].trim();
    const highlights = block.split(/^Highlights:\s*$/m)[1] ?? "";
    out.push({
      title,
      url,
      published: published && published !== "N/A" ? iso(published) : null,
      text: highlights.replace(/^# Thread\s*$/m, "").replace(/^-{3,}\s*$/m, "").trim(),
    });
  }
  return out;
}

export async function exaSearch(query: string, numResults: number): Promise<ExaResult[]> {
  const res = await fetch("https://mcp.exa.ai/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "web_search_exa", arguments: { query, numResults } } }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Exa HTTP ${res.status}`);
  const raw = await res.text();
  const payloads = raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim());
  const msg = JSON.parse(payloads.at(-1) ?? raw) as { error?: { message?: string }; result?: { isError?: boolean; content?: { type: string; text?: string }[] } };
  if (msg.error) throw new Error(str(msg.error.message) || "Exa error");
  const text = (msg.result?.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
  if (msg.result?.isError) throw new Error(text.slice(0, 160));
  return parseExaText(text);
}

export function agentReachQueries(cfg: ExtraSourcesConfig, keywords: string[], year = new Date().getFullYear()): string[] {
  const custom = cfg.agentReach.queries.map((q) => q.trim()).filter(Boolean);
  return custom.length ? custom : keywords.map((k) => `${k} job opening Indonesia ${year}`);
}

/**
 * Threads searches per keyword. Exa finds recent posts best with "site:" plus
 * the Indonesian wording, or with the month and year in the query.
 */
export function threadsQueries(keywords: string[], now: Date = new Date()): string[] {
  const month = now.toLocaleString("en-US", { month: "long" });
  const year = now.getFullYear();
  return [
    "site:threads.com lowongan kerja IT",
    "site:threads.com loker IT programmer",
    ...keywords.flatMap((k) => [`site:threads.com lowongan ${k}`, `threads.com hiring ${k} Indonesia ${month} ${year}`, `we are hiring ${k} remote Indonesia threads ${year}`]),
  ];
}

async function agentReach(cfg: ExtraSourcesConfig, keywords: string[], window: SearchConfig["postedWithin"], progress: (m: string) => void, errors: string[]): Promise<SourceJob[]> {
  const ar = cfg.agentReach;
  const out: SourceJob[] = [];
  const maxAge = { day: 1, week: 7, month: 31, any: Infinity }[window] * 86_400_000;
  const searches = [
    ...(ar.web ? agentReachQueries(cfg, keywords).map((q) => ({ q, threads: false })) : []),
    ...(ar.threads ? threadsQueries(keywords).map((q) => ({ q, threads: true })) : []),
  ];
  for (const { q, threads } of searches) {
    progress(`web search (Exa) — "${q}"`);
    try {
      for (const it of await exaSearch(q, threads ? Math.max(ar.limit, 25) : ar.limit)) {
        const isThreads = /threads\.(?:com|net)\//.test(it.url);
        if (threads && !isThreads) continue;
        const job = isThreads
          ? mapThreads({ url: it.url, title: it.title, description: it.text }, `threads: ${q}`)
          : mapWeb({ url: it.url, title: it.title.split("\n")[0], description: it.text }, "agentreach", `web: ${q}`, it.published);
        // Exa returns old pages too: drop the ones dated outside the window. Undated web pages stay.
        if (!job || (job.posted_at && Date.now() - new Date(job.posted_at).getTime() > maxAge)) continue;
        if (isThreads && (!job.posted_at || isThreadsJobPost(job))) continue;
        out.push(job);
      }
    } catch (e) {
      errors.push(`web search "${q}": ${(e as Error).message.slice(0, 160)}`);
    }
    await sleep(400);
  }
  return out;
}

// --- Entry point -------------------------------------------------------------

/** Called after each source with the new jobs (not seen earlier in this run) and the errors of that source. */
export type OnSource = (node: NodeId, jobs: SourceJob[], errors: string[], extra?: Record<string, unknown>) => Promise<void>;

export interface SourceHooks {
  /** Before each source starts (the hunt checks Stop here and marks the node running). */
  beforeSource?: (node: NodeId) => Promise<void>;
  /** Before each career-board company. */
  checkStop?: () => Promise<void>;
}

/**
 * Fetch every enabled extra source. A failing source is reported, not fatal.
 * With `onSource`, each source's jobs and errors are handed over as soon as it finishes.
 */
export async function fetchExtraSources(
  cfg: ExtraSourcesConfig,
  keywords: string[],
  window: SearchConfig["postedWithin"],
  progress: (m: string) => void,
  onSource?: OnSource,
  hooks: SourceHooks = {},
) {
  const jobs: SourceJob[] = [];
  const errors: string[] = [];
  // One posting can turn up under several keywords, or in two sources: keep the first.
  const seen = new Set<string>();
  const fresh = (list: SourceJob[]) => list.filter((j) => (seen.has(`${j.source}:${j.external_id}`) ? false : (seen.add(`${j.source}:${j.external_id}`), true)));
  const guard = async (name: string, fn: () => Promise<SourceJob[]>) => {
    const from = errors.length;
    let got: SourceJob[] = [];
    try {
      got = fresh(await fn());
      jobs.push(...got);
    } catch (e) {
      if ((e as Error)?.name === "StopRequested") throw e;
      errors.push(`${name}: ${(e as Error).message.slice(0, 200)}`);
    }
    return { jobs: got, errors: errors.slice(from) };
  };
  const step = async (node: NodeId, name: string, fn: () => Promise<SourceJob[]>, extra?: () => Record<string, unknown>) => {
    await hooks.beforeSource?.(node);
    const r = await guard(name, fn);
    if (!onSource) return;
    if (extra) await onSource(node, r.jobs, r.errors, extra());
    else await onSource(node, r.jobs, r.errors);
  };
  if (cfg.kalibrr) await step("kalibrr", "Kalibrr", () => kalibrr(keywords, progress));
  if (cfg.jobstreet) await step("jobstreet", "JobStreet", () => jobstreet(keywords, window, progress));
  if (cfg.glintsBrowser) await step("glints", "Glints", () => glintsBrowser(keywords, progress));
  if (cfg.firecrawl.glints || cfg.firecrawl.threads || cfg.firecrawl.webQueries.length) await step("firecrawl", "Firecrawl", () => firecrawlSources(cfg, keywords, window, progress, errors));
  if (cfg.agentReach.enabled) {
    // One search run feeds two nodes: Threads posts and the rest of the web.
    const ar = cfg.agentReach;
    if (ar.web) await hooks.beforeSource?.("web");
    if (ar.threads) await hooks.beforeSource?.("threads");
    const r = await guard("agent-reach", () => agentReach(cfg, keywords, window, progress, errors));
    if (onSource && ar.web && ar.threads) {
      // Split only when both run. A web search can also return Threads posts, and those stay with the web node otherwise.
      const isThreadsError = (e: string) => /^web search ".*threads/i.test(e);
      await onSource("web", r.jobs.filter((j) => j.source !== "threads"), r.errors.filter((e) => !isThreadsError(e)));
      await onSource("threads", r.jobs.filter((j) => j.source === "threads"), r.errors.filter(isThreadsError));
    } else if (onSource && (ar.web || ar.threads)) {
      await onSource(ar.web ? "web" : "threads", r.jobs, r.errors);
    }
  }
  // The free Threads search failed or found nothing: search Threads itself, signed in as you.
  if (cfg.sessionFallback.threads && cfg.agentReach.enabled && cfg.agentReach.threads) {
    const failed = errors.some((e) => /^web search ".*threads/i.test(e) || e.startsWith("agent-reach"));
    if (failed || !jobs.some((j) => j.source === "threads")) {
      const { threadsSessionSearch } = await import("./session");
      const maxSearches = cfg.sessionFallback.maxSearches;
      let searchesUsed = 0;
      // One progress line per search page opened.
      const counted = (m: string) => {
        searchesUsed++;
        progress(m);
      };
      await step("threads_login", "Threads (your login)", () => threadsSessionSearch(keywords, maxSearches, counted, errors), () => ({ searchesUsed, maxSearches }));
    }
  }
  if (cfg.ats.enabled && cfg.ats.companies.length) {
    const { fetchAts } = await import("./boards");
    await step("ats", "Career boards", () => fetchAts(cfg.ats, progress, errors, hooks.checkStop));
  }
  if (cfg.boards.dealls || cfg.boards.techinasia || cfg.boards.karirhub || cfg.boards.mycareersfuture) {
    const { fetchBoards } = await import("./boards");
    await step("boards", "Job boards", () => fetchBoards(cfg.boards, keywords, progress, errors));
  }
  if (cfg.gigs) {
    const { fetchGigs } = await import("./gigs");
    await step("gigs", "Hiring posts", () => fetchGigs(keywords, window, progress, errors));
  }
  return { jobs, errors };
}
