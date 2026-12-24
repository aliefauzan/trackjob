import { SENIORITY_LABEL, type SearchConfig } from "./config";
import * as repo from "./repo";
import { isClosedPage, isCourse, isListPage } from "./scraper/web-job";
import { getConfig } from "./settings";
import type { JobRow } from "./types";

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

function containsWord(haystack: string, needle: string) {
  const n = needle.trim();
  if (!n) return false;
  const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, "iu").test(haystack);
}

const YEARS_RE = /(?<![\d.,])(\d{1,2}(?:[.,]5)?)\s*(?:\+|plus)?\s*(?:(?:-|–|to|s\.?\s?\/?\s?d\.?|sampai|hingga)\s*\d{1,2}\s*)?\+?\s*(?:years?|yrs?|tahun)\b/gi;
/** Words near the number that make it an experience requirement… */
const YEARS_CONTEXT = /experien|pengalaman|working|hands-on|professional|commercial|industry|relevant|minimal|minimum|at least|track record/i;
/** …and words that make it something else (age limits, company history, nice-to-haves). */
const YEARS_NOT = /usia|umur|\bage\b|old\b|founded|berdiri|since|sejak|prefer|nice to have|bonus|advantage|diutamakan|nilai tambah|contract|kontrak/i;

/** "studi S1 max. 6 tahun" is a limit, not a requirement. */
const YEARS_MAX = /\b(?:max|maks|maksimal|maximum|maximal|up to|kurang dari)\W*$/i;
/** The company about itself: "a consulting company with more than 10 years of experience", "we have over 5 years of experience". */
const YEARS_HISTORY = /(?:\b(?:company|firm|consultancy|agency|perusahaan)\b[^.•:;]{0,12}\s(?:more than|over|lebih dari)|\bwe(?:'ve| have| bring)(?: had)?(?: more than| over)?)\s*$/i;
/** One ad for several levels: "minimum 2 years (Junior) / minimum 5 years (Senior)". The senior figure is not for you. */
const TIERED = /\b(?:junior|middle|mid[- ]level)\b/i;
const SENIOR_BEFORE = /\bsenior(?:[- ]level)?\s*[:–-]\s*(?:min\w*\.?\s*)?$/i;
const SENIOR_AFTER = /^\s*(?:\(|for |untuk )\s*senior/i;

/** Highest "N years of experience" a posting asks for (lower bound of a range), with the phrase that says so. */
export function requiredYears(text: string): { years: number; snippet: string } | null {
  let best: { years: number; snippet: string } | null = null;
  for (const m of text.matchAll(YEARS_RE)) {
    const years = Number(m[1].replace(",", "."));
    if (!years || years > 15) continue;
    const at = m.index ?? 0;
    const sentence = text.slice(Math.max(0, at - 50), at + m[0].length + 60);
    const before = text.slice(Math.max(0, at - 30), at);
    if (YEARS_MAX.test(before) || YEARS_HISTORY.test(text.slice(Math.max(0, at - 60), at))) continue;
    if (TIERED.test(text) && (SENIOR_BEFORE.test(before) || SENIOR_AFTER.test(text.slice(at + m[0].length)))) continue;
    if (!YEARS_CONTEXT.test(sentence) || YEARS_NOT.test(sentence)) continue;
    if (!best || years > best.years) best = { years, snippet: sentence.replace(/\s+/g, " ").trim() };
  }
  return best;
}

/** `tj add` stores this in `search_query`, the form in the app the source "manual": the user chose the job, so the filters and the age limit leave it alone. */
export const ADDED_BY_HAND = "Added by hand";
export const addedByHand = (job: { source?: string; search_query?: string | null }) => job.source === "manual" || !!job.search_query?.startsWith(ADDED_BY_HAND);

/** In Indonesia "Staff IT", "IT Support Staff" or "Fullstack Developer Staff" is a plain employee, not the level above senior ("Staff Engineer"). */
const PLAIN_STAFF = /\bstaff\s+(?:it|web|programmer)\b|\b(?:it|web|programmer|developer|engineer)\s+staff\b(?!\s+(?:\w+\s+)?(?:engineer|developer)\b)|\bit\b.*\bstaff\s*$|\bmember of technical staff\b/i;
/** "Staff Backend Developer" at a "PT …" or "CV …" is the same plain employee. */
const LOCAL_COMPANY = /^(?:pt|cv)\b/i;
const JUNIOR_TITLE = /\b(?:junior|jr|intern(?:ship)?|magang|fresh ?grad(?:uate)?s?|entry[- ]level)\b/i;

/** The title without level words that do not raise the bar: "Staff IT", "Software Architect Intern", "Junior & Senior Web Developer". */
export function plainTitle(title: string, company = ""): string {
  let t = title;
  if (PLAIN_STAFF.test(t) || (LOCAL_COMPANY.test(company.trim()) && /^staff\b.*\b(?:developer|programmer)\b/i.test(t.trim()))) t = t.replace(/\bstaff\b/gi, " ");
  if (JUNIOR_TITLE.test(t)) t = t.replace(/\b(?:senior|sr|lead|principal|architect|expert)\b/gi, " ");
  return t;
}

/** The ad itself is open to beginners. LinkedIn puts "Mid-Senior level" on many of these: it is the default of its form. */
export function openToJuniors(job: { title: string; description_text?: string | null }): boolean {
  if (JUNIOR_TITLE.test(job.title)) return true;
  const desc = job.description_text ?? "";
  const asked = requiredYears(desc);
  return asked ? asked.years <= 2 : /\bfresh ?grad(?:uate)?s?\b[^.\n]{0,40}\b(?:welcome|dipersilakan|silakan|bisa|boleh)\b|\b(?:open to|welcome|terbuka (?:untuk|bagi))\b[^.\n]{0,20}\bfresh ?grad/i.test(desc);
}

/** What the stored ad says about itself: the last day to apply passed since it was found, or it is a page of many jobs or a course. */
export function notOpenReason(job: { title: string; description_text?: string | null }): string | null {
  if (isListPage(job.title)) return "not a job posting (a list of jobs)";
  if (isCourse(job.title, job.description_text ?? "")) return "not a job posting (a course)";
  return isClosedPage(job.description_text ?? "") ? "no longer accepting applications" : null;
}

export function filterReason(
  job: { title: string; company: string; description_text?: string | null; seniority?: string | null },
  cfg: SearchConfig,
): string | null {
  const title = plainTitle(job.title, job.company);
  const t = cfg.excludeTitleKeywords.find((k) => containsWord(title, k));
  if (t) return `title contains "${t}"`;
  const c = cfg.excludeCompanies.find((k) => job.company.toLowerCase().includes(k.trim().toLowerCase()) && k.trim());
  if (c) return `excluded company "${c}"`;
  const s = job.seniority?.trim().toLowerCase();
  const senior = s ? cfg.excludeSeniority.find((k) => SENIORITY_LABEL[k].toLowerCase() === s) : undefined;
  if (senior && !(senior === "mid_senior" && openToJuniors(job))) return `seniority "${SENIORITY_LABEL[senior]}"`;
  const desc = job.description_text ?? "";
  const d = cfg.excludeDescriptionKeywords.find((k) => containsWord(desc, k));
  if (d) return `description contains "${d}"`;
  if (cfg.maxYearsRequired > 0) {
    const req = requiredYears(desc);
    if (req && req.years > cfg.maxYearsRequired) return `asks for ${req.years}+ years ("…${req.snippet.slice(0, 90)}…")`;
  }
  if (cfg.requireAnyKeywords.length && !cfg.requireAnyKeywords.some((k) => containsWord(`${job.title}\n${desc}`, k))) {
    return `none of the required keywords found`;
  }
  return null;
}

/**
 * Run the current filters over jobs still in "new" (scraped before the rule existed).
 * Never touches jobs you've moved yourself, also not one you took back from Skipped. dryRun = only count.
 */
export async function refilterJobs(dryRun: boolean): Promise<{ skipped: number; examples: string[] }> {
  const [cfg, jobs] = await Promise.all([getConfig("search"), repo.listJobs({ stages: ["new"], notTakenBack: true, limit: null })]);
  const hits = jobs
    .map((j) => ({ j, reason: addedByHand(j) ? null : filterReason(j, cfg) }))
    .filter((x): x is { j: JobRow; reason: string } => !!x.reason);
  if (!dryRun) {
    for (const { j, reason } of hits) await repo.skipJob(j.id, reason, `Re-filter: ${reason}`);
  }
  return { skipped: hits.length, examples: hits.slice(0, 5).map(({ j, reason }) => `${j.title} @ ${j.company}: ${reason}`) };
}

/** Age of a posting in days: posted date when known, else when we first saw it. */
/**
 * LinkedIn's guest search ignores f_WT=2 at times and returns onsite jobs for a
 * remote query. Keep a remote-query result only when the posting itself says remote.
 */
export function looksRemote(job: { title?: string | null; location?: string | null; description_text?: string | null }): boolean {
  if (/\(\s*on-?site\s*\)/i.test(job.title ?? "")) return false;
  const text = `${job.title ?? ""} ${job.location ?? ""} ${job.description_text ?? ""}`;
  return /\bremote\b|\bwfh\b|work from home|work from anywhere|\bremoto\b|télétravail/i.test(text);
}

/** A place that a search without "remote only" covers too: an onsite job there is as welcome as a remote one. */
export function onsiteIsFine(location: string | null | undefined, queries: SearchConfig["queries"]): boolean {
  const where = (location ?? "").toLowerCase();
  return queries.some((q) => q.enabled && !q.remoteOnly && where.includes(q.location.trim().toLowerCase()));
}

export function ageDays(job: { posted_at: string | null; scraped_at: string }): number {
  const raw = job.posted_at ?? job.scraped_at;
  const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00` : raw.replace(" ", "T") + (raw.includes("T") ? "" : "Z"));
  return Number.isNaN(t) ? 0 : (Date.now() - t) / 86_400_000;
}

/** Older than maxJobAgeDays, or no longer open by its own words → Skipped. Only New/Shortlisted; anything you've moved further, or took back from Skipped, stays. */
export async function expireStaleJobs(): Promise<number> {
  const days = (await getConfig("search")).maxJobAgeDays;
  let moved = 0;
  for (const j of await repo.listJobs({ stages: ["new", "shortlisted"], notTakenBack: true, limit: null })) {
    if (addedByHand(j)) continue;
    // Posted dates are day-precision, so allow the rest of the last day.
    const reason = notOpenReason(j) ?? (days && !j.starred && ageDays(j) > days + 1 ? `posted more than ${days} days ago` : null);
    if (reason && (await repo.skipJob(j.id, reason, `Expired: ${reason}`))) moved++;
  }
  return moved;
}
