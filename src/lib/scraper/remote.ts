import * as cheerio from "cheerio";
import { BOARD_LABEL, REMOTE_BOARDS, type RemoteBoard, type RemoteBoardsConfig, type SearchConfig } from "../config";
import { htmlToText } from "./linkedin";
import { fixDoubleEntities, fixMojibake } from "../text-repair";

/**
 * International remote job boards with public APIs / RSS feeds. No login, one
 * or a few requests per board per run. Remotive and Remote OK ask for a link
 * back: each job keeps the board's own URL, shown as "Open posting".
 */

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

export interface RemoteJob {
  source: RemoteBoard;
  external_id: string;
  url: string;
  title: string;
  company: string;
  company_logo: string | null;
  /** Who may apply, as the board states it ("Worldwide", "USA only", …). Empty = not stated. */
  region: string;
  employment_type: string | null;
  description_html: string;
  description_text: string;
  posted_at: string | null;
  salary: string | null;
  tags: string[];
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json, application/rss+xml, */*" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

/** The jobs in a board's answer. An answer without a list is a changed site, not "no jobs today". */
const jobsIn = (v: unknown): Record<string, unknown>[] => {
  if (!Array.isArray(v)) throw new Error("the answer has no list of jobs (the site may have changed)");
  return v;
};
const str = (v: unknown) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v));
const iso = (v: unknown) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  // Remotive's "2026-12-18T17:17:18" has no zone: its own page says UTC.
  const d = Number.isFinite(n) && String(v).length >= 9 ? new Date(n * 1000) : new Date(/\dT[\d:.]+$/.test(String(v)) ? `${v}Z` : String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const money = (min: unknown, max: unknown, cur = "USD") => {
  const a = Number(min) || 0;
  const b = Number(max) || 0;
  if (!a && !b) return null;
  // Posters sometimes type rupiah into a USD field: no job pays USD 3M+ a year.
  if (cur === "USD" && Math.max(a, b) >= 3_000_000) cur = "IDR";
  const f = (x: number) => x.toLocaleString("en-US");
  return a && b && a !== b ? `${cur} ${f(a)}–${f(b)}` : `${cur} ${f(a || b)}`;
};
const PERIOD: Record<string, string> = { annual: "year", yearly: "year", monthly: "month", weekly: "week", daily: "day", hourly: "hour" };

// --- Boards -----------------------------------------------------------------

/** Remotive: whole software-dev category in one request (they ask for low request volume). */
async function remotive(): Promise<RemoteJob[]> {
  const data = JSON.parse(await fetchText("https://remotive.com/api/remote-jobs?category=software-dev"));
  return jobsIn(data.jobs).map((j) => ({
    source: "remotive",
    external_id: str(j.id),
    url: str(j.url),
    title: str(j.title),
    company: str(j.company_name),
    company_logo: str(j.company_logo_url || j.company_logo) || null,
    region: str(j.candidate_required_location),
    employment_type: str(j.job_type).replace(/_/g, " ") || null,
    description_html: str(j.description),
    description_text: htmlToText(str(j.description)),
    posted_at: iso(j.publication_date),
    salary: str(j.salary) || null,
    tags: Array.isArray(j.tags) ? j.tags.map(str) : [],
  }));
}

/** Remote OK: latest ~100 jobs in one request; first element is the legal notice. */
async function remoteok(): Promise<RemoteJob[]> {
  const data = JSON.parse(await fetchText("https://remoteok.com/api"));
  return jobsIn(data)
    .slice(1)
    .filter((j: Record<string, unknown>) => j.id && j.position)
    .map((j: Record<string, unknown>) => ({
      source: "remoteok",
      external_id: str(j.id),
      url: str(j.url) || `https://remoteok.com/remote-jobs/${str(j.slug)}`,
      // Remote OK's API sends UTF-8 text decoded as Latin-1 ("thatâs"): repair it.
      title: fixMojibake(str(j.position)),
      company: fixMojibake(str(j.company)),
      company_logo: str(j.company_logo || j.logo) || null,
      region: fixMojibake(str(j.location)),
      employment_type: null,
      description_html: fixDoubleEntities(fixMojibake(str(j.description))),
      description_text: htmlToText(fixDoubleEntities(fixMojibake(str(j.description)))),
      posted_at: iso(j.date ?? j.epoch),
      // Remote OK's salary fields are yearly, but some posters type an hourly rate: nobody earns USD 32 a year.
      salary: money(j.salary_min, j.salary_max)?.concat(Math.max(Number(j.salary_min) || 0, Number(j.salary_max) || 0) < 500 ? " /hour" : " /year") ?? null,
      tags: Array.isArray(j.tags) ? j.tags.map(str) : [],
    }));
}

/** Himalayas: search API, one request per keyword. */
async function himalayas(keywords: string[]): Promise<RemoteJob[]> {
  const out: RemoteJob[] = [];
  for (const q of keywords) {
    const data = JSON.parse(await fetchText(`https://himalayas.app/jobs/api/search?q=${encodeURIComponent(q)}&limit=20`));
    for (const j of jobsIn(data.jobs)) {
      const restrictions = Array.isArray(j.locationRestrictions) ? j.locationRestrictions.map(str) : [];
      out.push({
        source: "himalayas",
        external_id: str(j.guid || j.applicationLink),
        url: str(j.applicationLink || j.guid),
        title: str(j.title),
        company: str(j.companyName),
        company_logo: str(j.companyLogo) || null,
        // No restriction list = open worldwide.
        region: restrictions.length ? restrictions.join(", ") : "Worldwide",
        employment_type: str(j.employmentType) || null,
        description_html: str(j.description),
        description_text: htmlToText(str(j.description)),
        posted_at: iso(j.pubDate),
        salary: money(j.minSalary, j.maxSalary, str(j.currency) || "USD")?.concat(PERIOD[str(j.salaryPeriod)] ? ` /${PERIOD[str(j.salaryPeriod)]}` : "") ?? null,
        tags: [...(Array.isArray(j.categories) ? j.categories.map(str) : []), ...(Array.isArray(j.seniority) ? j.seniority.map(str) : [])],
      });
    }
  }
  return out;
}

const WWR_FEEDS = ["remote-full-stack-programming-jobs", "remote-front-end-programming-jobs", "remote-back-end-programming-jobs"];

/** We Work Remotely: category RSS feeds. Item titles are "Company: Role". */
async function weworkremotely(): Promise<RemoteJob[]> {
  const out: RemoteJob[] = [];
  for (const feed of WWR_FEEDS) {
    const $ = cheerio.load(await fetchText(`https://weworkremotely.com/categories/${feed}.rss`), { xml: true });
    if (!$("channel").length) throw new Error("the answer is not a job feed (the site may have changed)");
    $("item").each((_, el) => {
      const item = $(el);
      const full = str(item.find("title").first().text());
      const i = full.indexOf(":");
      const html = fixDoubleEntities(str(item.find("description").first().text()));
      const link = str(item.find("link").first().text()) || str(item.find("guid").first().text());
      out.push({
        source: "weworkremotely",
        external_id: link,
        url: link,
        title: i > 0 ? full.slice(i + 1).trim() : full,
        company: i > 0 ? full.slice(0, i).trim() : "",
        company_logo: item.find("media\\:content, content").attr("url") ?? null,
        region: [str(item.find("region").text()), str(item.find("country").text())].filter(Boolean).join(", "),
        employment_type: str(item.find("type").text()) || null,
        description_html: html,
        description_text: htmlToText(html),
        posted_at: iso(item.find("pubDate").text()),
        salary: null,
        // Not the feed category: every item in "Full-Stack Programming" would match "fullstack".
        tags: str(item.find("skills").text()).split(/[,;]/).map(str).filter(Boolean),
      });
    });
  }
  return out;
}

// --- Filters ----------------------------------------------------------------

/** Words that say nothing about the role, ignored when matching keywords. */
const GENERIC = new Set(["developer", "engineer", "programmer", "dev", "intern", "internship", "junior", "senior", "remote", "and", "the", "of"]);

/**
 * Job matches if its title or tags contain every core word of a keyword ("Flutter Developer" → flutter).
 * Every, not any: "Site Reliability Engineer" must not match "Site Supervisor", nor "Full Stack" a
 * "Full-Time" tag.
 */
export function matchesKeywords(job: Pick<RemoteJob, "title" | "tags">, keywords: string[]): boolean {
  const hay = ` ${[job.title, ...job.tags].join(" ").toLowerCase().replace(/[^a-z0-9+#.]+/g, " ")} `;
  const norm = (w: string) => w.replace(/[-\s]/g, "");
  const hayNorm = norm(hay);
  return keywords.some((k) => {
    const words = k.toLowerCase().split(/[^a-z0-9+#.]+/).filter((w) => w && !GENERIC.has(w));
    // "Fullstack" should match "Full-Stack"/"full stack" too, and the other way round.
    if (words.length > 1 && hay.includes(` ${words.join("")} `)) return true;
    return words.length > 0 && words.every((w) => hay.includes(` ${w} `) || (w.length > 4 && hayNorm.includes(norm(w))));
  });
}

/** Open to you if the board names no restriction, or names one of your regions. */
export function openToRegion(region: string, cfg: RemoteBoardsConfig): boolean {
  if (!cfg.regionFilter) return true;
  const r = region.trim().toLowerCase();
  if (!r || r === "remote") return true;
  return cfg.regionKeywords.some((k) => k.trim() && r.includes(k.trim().toLowerCase()));
}

const WINDOW_MS = { day: 86_400_000, week: 7 * 86_400_000, month: 30 * 86_400_000, any: Infinity } as const;

export function withinWindow(postedAt: string | null, window: SearchConfig["postedWithin"]): boolean {
  if (!postedAt || window === "any") return true;
  const t = new Date(postedAt).getTime();
  // An unreadable date is unknown, not old: keep the job.
  return Number.isNaN(t) || Date.now() - t <= WINDOW_MS[window];
}

/** Fetch every enabled board; a failing board is reported, not fatal. */
export async function fetchRemoteBoards(cfg: RemoteBoardsConfig, keywords: string[], progress: (m: string) => void) {
  const jobs: RemoteJob[] = [];
  const errors: string[] = [];
  // None ticked = all, like the other filters in Settings.
  for (const board of cfg.sources.length ? cfg.sources : REMOTE_BOARDS) {
    progress(`Remote boards — ${BOARD_LABEL[board]}…`);
    try {
      const got =
        board === "remotive" ? await remotive()
        : board === "remoteok" ? await remoteok()
        : board === "himalayas" ? await himalayas(keywords)
        : await weworkremotely();
      jobs.push(...got.filter((j) => j.external_id && j.title));
    } catch (e) {
      errors.push(`${BOARD_LABEL[board]}: ${(e as Error).message.slice(0, 200)}`);
    }
  }
  return { jobs, errors };
}
