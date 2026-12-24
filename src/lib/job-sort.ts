import { sourceLabel } from "./config";
import { salaryPerMonthUsd } from "./salary";
import { STAGES, type JobRow } from "./types";

/** Columns a job table can be sorted by (the `sort` URL param). */
export const SORT_KEYS = ["title", "score", "salary", "posted", "source", "applied", "status", "next"] as const;
export type SortKey = (typeof SORT_KEYS)[number];
export type SortDir = "asc" | "desc";

/** Direction a column starts in on its first click: biggest / newest first. */
export const FIRST_DIR: Record<SortKey, SortDir> = {
  title: "asc",
  score: "desc",
  salary: "desc",
  posted: "desc",
  source: "asc",
  applied: "desc",
  status: "asc",
  next: "asc",
};

/** The `q` parameter as text to look for: no spaces around it, no NUL (Postgres refuses it), not endless. */
export const readQuery = (q: string | string[] | undefined): string => (typeof q === "string" ? q.replaceAll("\0", "").trim().slice(0, 200) : "");

export type SortBy = { key: SortKey; dir: SortDir };

export function readSort(params: Record<string, string | string[] | undefined>, fallback: SortKey): SortBy & { then: SortBy | null } {
  const key = (SORT_KEYS as readonly string[]).includes(String(params.sort)) ? (params.sort as SortKey) : fallback;
  const dir = params.dir === "asc" || params.dir === "desc" ? params.dir : FIRST_DIR[key];
  // A second column breaks ties in the first ("newest, then best paid"): the `then` / `thenDir` params.
  const thenKey = (SORT_KEYS as readonly string[]).includes(String(params.then)) && params.then !== key ? (params.then as SortKey) : null;
  const thenDir = params.thenDir === "asc" || params.thenDir === "desc" ? params.thenDir : thenKey ? FIRST_DIR[thenKey] : "desc";
  return { key, dir, then: thenKey ? { key: thenKey, dir: thenDir } : null };
}

const time = (iso: string | null) => (iso ? new Date(iso).getTime() : null);
/** The calendar day (local time) of a date, so jobs posted the same day tie. */
const day = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const DATE_KEYS = new Set<SortKey>(["posted", "applied", "next"]);

function value(job: JobRow, key: SortKey, byDay = false): number | string | null {
  if (byDay && DATE_KEYS.has(key)) return day(key === "posted" ? job.posted_at : key === "applied" ? job.applied_at : (job.next_action_at ?? job.interview_at));
  switch (key) {
    // Ignore leading brackets, emoji and punctuation: "(Senior) iOS" sorts under S.
    case "title": return job.title.toLowerCase().replace(/^[^\p{L}\p{N}]+/u, "");
    // Ranked rows carry the AI score or, when unrated, the instant estimate.
    case "score": return "rank" in job && typeof job.rank === "number" ? job.rank : job.score;
    case "salary": return salaryPerMonthUsd(job.salary);
    case "posted": return time(job.posted_at);
    case "source": return sourceLabel(job.source).toLowerCase();
    case "applied": return time(job.applied_at);
    case "status": return STAGES.indexOf(job.stage);
    case "next": return time(job.next_action_at ?? job.interview_at);
  }
}

type Val = number | string | null;

/** Compare one column: rows with no value go last, whichever the direction. */
function compare(a: Val, b: Val, dir: SortDir): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  const sign = dir === "asc" ? 1 : -1;
  return a < b ? -sign : a > b ? sign : 0;
}

/**
 * Sort by one column, or by two: the second only orders rows the first leaves tied.
 * With a second column, dates compare by day ("newest, then best paid" ranks each
 * day's jobs by pay instead of by posting minute).
 */
export function sortJobs<T extends JobRow>(jobs: T[], key: SortKey, dir: SortDir, then?: SortBy | null): T[] {
  const byDay = !!then;
  return jobs
    .map((job, index) => ({ job, index, v: value(job, key, byDay), w: then ? value(job, then.key) : null }))
    .sort((a, b) => compare(a.v, b.v, dir) || (then ? compare(a.w, b.w, then.dir) : 0) || a.index - b.index)
    .map(({ job }) => job);
}
