import * as cheerio from "cheerio";
import { usableLogo } from "../company-logo";
import type { SearchConfig } from "../config";

/**
 * Scrapes LinkedIn's public "guest" job endpoints — the same ones that power
 * linkedin.com/jobs when you're logged out. No login is used here, so your
 * LinkedIn account is never exposed to the scraper.
 */

const BASE = "https://www.linkedin.com/jobs-guest/jobs/api";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const PAGE_SIZE = 10;

const TPR = { day: "r86400", week: "r604800", month: "r2592000", any: "" } as const;
const WT = { onsite: "1", remote: "2", hybrid: "3" } as const;
const EXP = { internship: "1", entry: "2", associate: "3", mid_senior: "4", director: "5", executive: "6" } as const;
const JT = { full_time: "F", part_time: "P", contract: "C", temporary: "T", internship: "I" } as const;

export interface JobCard {
  externalId: string;
  url: string;
  title: string;
  company: string;
  companyUrl: string | null;
  companyLogo: string | null;
  location: string | null;
  /** Exact posting time worked out from "5 minutes ago" (ISO), else the card's date. */
  postedAt: string | null;
  /** "5 minutes ago" as shown on the card. */
  postedAgo: string | null;
  salary: string | null;
}

export interface JobDetail {
  title: string | null;
  company: string | null;
  companyUrl: string | null;
  location: string | null;
  descriptionHtml: string;
  descriptionText: string;
  seniority: string | null;
  employmentType: string | null;
  jobFunction: string | null;
  industries: string | null;
  applicants: string | null;
  applyType: "easy_apply" | "external" | "unknown";
  /** "2 weeks ago" / "Reposted 3 days ago" as shown on the posting. */
  postedAgo: string | null;
  /** Posting time worked out from postedAgo (ISO timestamp), or null. */
  postedAt: string | null;
  /** Pay shown in the posting's compensation box, if any. */
  salary: string | null;
  /** LinkedIn shows "No longer accepting applications". */
  closed: boolean;
}

export class RateLimitedError extends Error {}

export function buildSearchUrl(keywords: string, location: string, cfg: SearchConfig, start: number, remoteOnly = false): string {
  const p = new URLSearchParams({ keywords, location, start: String(start) });
  if (cfg.postedWithinHours) p.set("f_TPR", `r${cfg.postedWithinHours * 3600}`);
  else if (TPR[cfg.postedWithin]) p.set("f_TPR", TPR[cfg.postedWithin]);
  if (remoteOnly) p.set("f_WT", WT.remote);
  else if (cfg.workplace.length) p.set("f_WT", cfg.workplace.map((w) => WT[w]).join(","));
  if (cfg.experienceLevels.length) p.set("f_E", cfg.experienceLevels.map((e) => EXP[e]).join(","));
  if (cfg.jobTypes.length) p.set("f_JT", cfg.jobTypes.map((j) => JT[j]).join(","));
  if (cfg.easyApplyOnly) p.set("f_AL", "true");
  return `${BASE}/seeMoreJobPostings/search?${p}`;
}

async function get(url: string, attempt = 0): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9,id;q=0.8" } });
  if (res.status === 429 || res.status === 999) {
    if (attempt >= 2) throw new RateLimitedError(`LinkedIn rate-limited the scraper (HTTP ${res.status}). Try again later.`);
    await sleep(15_000 * (attempt + 1));
    return get(url, attempt + 1);
  }
  if (res.status === 404 || res.status === 400) return "";
  if (!res.ok) throw new Error(`LinkedIn HTTP ${res.status} for ${url}`);
  return res.text();
}

export async function searchPage(keywords: string, location: string, cfg: SearchConfig, page: number, remoteOnly = false): Promise<JobCard[]> {
  const html = await get(buildSearchUrl(keywords, location, cfg, page * PAGE_SIZE, remoteOnly));
  if (!html.trim()) return [];
  const $ = cheerio.load(html);
  const cards: JobCard[] = [];
  $("[data-entity-urn]").each((_, el) => {
    const card = $(el);
    const id = card.attr("data-entity-urn")?.split(":").pop();
    if (!id) return;
    const href = card.find("a.base-card__full-link").attr("href") ?? "";
    const postedAgo = clean(card.find("time").text()) || null;
    cards.push({
      externalId: id,
      url: href ? href.split("?")[0] : `https://www.linkedin.com/jobs/view/${id}`,
      title: clean(card.find(".base-search-card__title").text()),
      company: clean(card.find(".base-search-card__subtitle").text()),
      companyUrl: card.find(".base-search-card__subtitle a").attr("href")?.split("?")[0] ?? null,
      companyLogo: usableLogo(card.find("img").attr("data-delayed-url")),
      location: clean(card.find(".job-search-card__location").text()) || null,
      postedAt: (postedAgo && agoToTimestamp(postedAgo)) || (card.find("time").attr("datetime") ?? null),
      postedAgo,
      salary: clean(card.find(".job-search-card__salary-info").text()) || null,
    });
  });
  return cards;
}

export async function fetchDetail(externalId: string): Promise<JobDetail | null> {
  const html = await get(`${BASE}/jobPosting/${externalId}`);
  if (!html.trim()) return null;
  const $ = cheerio.load(html);

  const criteria: Record<string, string> = {};
  $(".description__job-criteria-item").each((_, el) => {
    const k = clean($(el).find(".description__job-criteria-subheader").text()).toLowerCase();
    criteria[k] = clean($(el).find(".description__job-criteria-text").text());
  });

  const descEl = $(".show-more-less-html__markup").first();
  const descriptionHtml = (descEl.html() ?? "").trim();
  const descriptionText = htmlToText(descriptionHtml);

  const postedAgo = clean($(".posted-time-ago__text").first().text()) || null;
  const applyType = html.includes("apply-link-onsite")
    ? "easy_apply"
    : html.includes("apply-link-offsite")
      ? "external"
      : "unknown";

  return {
    title: clean($(".top-card-layout__title").text()) || null,
    company: clean($(".topcard__org-name-link").text()) || null,
    companyUrl: $(".topcard__org-name-link").attr("href")?.split("?")[0] ?? null,
    location: clean($(".topcard__flavor--bullet").first().text()) || null,
    descriptionHtml,
    descriptionText,
    seniority: criteria["seniority level"] ?? null,
    employmentType: criteria["employment type"] ?? null,
    jobFunction: criteria["job function"] ?? null,
    industries: criteria["industries"] ?? null,
    applicants: clean($(".num-applicants__caption").text()) || null,
    applyType,
    postedAgo,
    postedAt: postedAgo ? agoToTimestamp(postedAgo) : null,
    salary: clean($(".compensation__salary, .salary.compensation__salary").first().text()) || null,
    closed: /no longer accepting applications/i.test(html),
  };
}

const AGO_UNIT_DAYS: Record<string, number> = { minute: 0, hour: 0, day: 1, week: 7, month: 30, year: 365 };

/**
 * "3 days ago", "Reposted 2 weeks ago", "an hour ago", "30+ days ago" → the
 * calendar date that many days before `now` (YYYY-MM-DD). Null if unparseable.
 */
export function agoToDate(text: string, now: Date = new Date()): string | null {
  const m = text.toLowerCase().match(/(\d+|an?|one)\+?\s*(minute|hour|day|week|month|year)s?\s+ago/);
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
  const days = n * AGO_UNIT_DAYS[m[2]];
  const d = new Date(now.getTime() - days * 86_400_000);
  return d.toISOString().slice(0, 10);
}

const AGO_UNIT_SECONDS: Record<string, number> = {
  second: 1, sec: 1, minute: 60, min: 60, hour: 3_600, hr: 3_600, day: 86_400, week: 604_800, month: 2_592_000, year: 31_536_000,
  detik: 1, menit: 60, jam: 3_600, hari: 86_400, minggu: 604_800, bulan: 2_592_000, tahun: 31_536_000,
};

/**
 * "17 seconds ago", "5 minutes ago", "Reposted 2 hours ago", "3 days ago",
 * "2 jam yang lalu", "Just now" → the moment that long before `now` (ISO).
 * Exact to the second for seconds/minutes/hours; days and up are approximate.
 */
export function agoToTimestamp(text: string, now: Date = new Date()): string | null {
  const t = text.toLowerCase();
  if (/\bjust now\b|\bbaru saja\b/.test(t)) return now.toISOString();
  const m = t.match(/\b(\d+|an?|one|se)\+?\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|detik|menit|jam|hari|minggu|bulan|tahun)\b(?:\s+yang)?\s+(?:ago|lalu)/);
  if (!m) return null;
  const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
  const unit = m[2].replace(/s$/, "");
  const seconds = AGO_UNIT_SECONDS[unit];
  if (seconds === undefined) return null;
  return new Date(now.getTime() - n * seconds * 1000).toISOString();
}

/** Turn block-level tags into newlines so the plain text keeps its structure for the LLM. */
export function htmlToText(html: string): string {
  const textHtml = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|ul|ol|h\d|div)>/gi, "\n").replace(/<li[^>]*>/gi, "• ");
  // The body, not every "div": an ad with nested divs would come out once per level.
  return cheerio
    .load(textHtml)("body")
    .text()
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function clean(s: string): string {
  // Some employers' titles arrive escaped twice: "Cloud Engineer &#8211; Jakarta".
  const plain = s.replace(/&(?:amp;)?#(\d{2,5});/g, (_, n) => String.fromCharCode(Number(n)));
  return plain.replace(/\s+/g, " ").trim();
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/** Random jitter so requests don't look machine-timed. */
export function politeDelay(baseMs: number) {
  return sleep(baseMs + Math.floor(Math.random() * baseMs * 0.6));
}
