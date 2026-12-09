import { cache } from "react";
import { getConfig, getProfile } from "./settings";
import * as repo from "./repo";
import { quickFit, skillTokens, type QuickFit, type QuickFitContext } from "./quick-fit";
import { STAGES, type JobRow, type Stage } from "./types";

/** Places that count as "home" when the searches target Indonesia (job boards rarely add the country). */
const INDONESIA_PLACES = [
  "indonesia", "jakarta", "bali", "denpasar", "badung", "bandung", "surabaya", "yogyakarta", "jogja", "sleman",
  "semarang", "solo", "surakarta", "malang", "medan", "makassar", "tangerang", "bekasi", "depok", "bogor",
  "batam", "balikpapan", "banten", "jawa", "java", "sumatra", "sulawesi", "kalimantan", "riau",
];

export async function fitContext(): Promise<QuickFitContext> {
  const [search, { cv }] = await Promise.all([getConfig("search"), getProfile()]);
  const roles = [
    ...search.queries.filter((q) => q.enabled).map((q) => q.keywords),
    ...search.extraSources.keywords,
    ...search.remoteBoards.keywords,
  ];
  const skills = skillTokens((cv?.skills ?? []).flatMap((group) => group.items));
  // Home = the country searched most often; other searched places are targets, not home.
  // A remote-only query says "remote jobs from there", not "I'd work onsite there".
  const places = search.queries
    .filter((q) => q.enabled && !q.remoteOnly)
    .map((q) => q.location.toLowerCase().split(",").map((p) => p.trim()).filter((p) => p && p !== "worldwide" && p !== "remote"))
    .filter((parts) => parts.length > 0);
  const countryCount = new Map<string, number>();
  for (const parts of places) countryCount.set(parts.at(-1)!, (countryCount.get(parts.at(-1)!) ?? 0) + 1);
  const homeCountry = [...countryCount].sort((a, b) => b[1] - a[1])[0]?.[0];
  const home = new Set<string>();
  const targets = new Set<string>();
  for (const parts of places) for (const p of parts) (parts.at(-1) === homeCountry ? home : targets).add(p);
  if (home.has("indonesia")) INDONESIA_PLACES.forEach((p) => home.add(p));
  if (cv?.contact.location) home.add(cv.contact.location.toLowerCase().split(",")[0].trim());
  return {
    roles,
    skills,
    maxYears: search.maxYearsRequired > 0 ? search.maxYearsRequired : 3,
    home: [...home].filter(Boolean),
    targets: [...targets].filter((t) => !home.has(t)),
  };
}

export type RankedJob = JobRow & { fit: QuickFit; rank: number };

/** The score a job is ranked by: the AI rating when there is one, else the instant estimate. */
export function rankScore(job: JobRow, fit: QuickFit) {
  return job.score ?? fit.score;
}

/** Same role at the same company, ignoring "PT", "Limited", punctuation and case. */
export function roleKey(job: Pick<JobRow, "title" | "company">) {
  const company = job.company.toLowerCase().replace(/\b(pt|tbk|ltd|limited|inc|llc|corp|co)\b\.?/g, "").replace(/[^\p{L}\p{N}]+/gu, "");
  const title = job.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return `${company}|${title}`;
}

/** Stages after the decision to apply: a repost of one of these is not a new match. */
const DECIDED: Stage[] = STAGES.filter((s) => !["new", "shortlisted", "skipped"].includes(s));

/** Role keys of jobs you already decided to apply to (for spotting reposts). */
export const appliedRoleKeys = cache(async () => new Set((await repo.listJobs({ stages: DECIDED, sort: "recent", limit: 5000 })).map(roleKey)));

/** Instant estimates are rougher than AI ratings, so they need a higher bar to count as a match. */
export const ESTIMATE_MARGIN = 10;

/**
 * Best matches = jobs still waiting for a decision (New or Shortlisted) whose AI rating reaches
 * the shortlist bar, or, when not rated yet, whose instant estimate reaches a slightly higher bar.
 * Reposts of a role you already applied to are left out. Everything else stays in "Not reviewed".
 */
export const bestMatches = cache(async (q?: string): Promise<{ jobs: RankedJob[]; min: number; estimateMin: number }> => {
  const [ctx, auto, rows, applied] = await Promise.all([
    fitContext(),
    getConfig("automation"),
    repo.listJobs({ stages: ["new", "shortlisted"], q, sort: "score", limit: 5000 }),
    appliedRoleKeys(),
  ]);
  const min = auto.shortlistMinScore;
  const estimateMin = Math.min(100, min + ESTIMATE_MARGIN);
  const jobs = rows
    .filter((job) => !applied.has(roleKey(job)))
    .map((job) => {
      const fit = quickFit(job, ctx);
      return { ...job, fit, rank: rankScore(job, fit) };
    })
    .filter((job) => (job.score != null ? job.score >= min : job.fit.score >= estimateMin))
    .sort((a, b) => Number(b.starred) - Number(a.starred) || b.rank - a.rank || (b.posted_at ?? "").localeCompare(a.posted_at ?? ""));
  return { jobs, min, estimateMin };
});

/** Fit estimates for any list of jobs (for the other Find jobs tabs). */
export const fitFor = cache(async () => {
  const ctx = await fitContext();
  return (job: JobRow) => quickFit(job, ctx);
});
