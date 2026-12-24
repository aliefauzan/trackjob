import { getDb } from "./db";
import { noopReporter, type Reporter } from "./hunt/reporter";
import * as repo from "./repo";
import { fetchDetail, politeDelay, RateLimitedError } from "./scraper/linkedin";
import { enrichFullAds, FULL_AD_LIKE, FULL_AD_SOURCES, type FullAdJob } from "./scraper/full-ads";
import type { JobRow } from "./types";
import { changeStage } from "./stage-hooks";

export type Progress = (msg: string) => void;

export interface EnrichLinkedinResult {
  attempted: number;
  updated: number;
  closed: number;
  missing: number;
  rateLimited: boolean;
}

/**
 * Fill in LinkedIn jobs that have no description or posting date (all open ones with `all`), and
 * move postings LinkedIn marks closed to Skipped. Must run inside `runAsOwner`. A `StopRequested`
 * from the reporter propagates.
 */
export async function enrichLinkedin(opts: { all: boolean }, progress: Progress, reporter: Reporter = noopReporter): Promise<EnrichLinkedinResult> {
  const node = reporter.node("enrich");
  node.state("running");
  const { all } = opts;
  const jobs = (await repo.listJobs({ stages: ["new", "shortlisted", "ready"], limit: 2000 }))
    .filter((j) => j.source === "linkedin" && /^\d+$/.test(j.external_id))
    .filter((j) => all || !j.description_text || !j.posted_at);
  progress(`${jobs.length} LinkedIn job(s) to check.`);

  let attempted = 0;
  let updated = 0;
  let closed = 0;
  let missing = 0;
  let errors = 0;
  let rateLimited = false;
  for (const [i, job] of jobs.entries()) {
    await reporter.checkStop();
    if (i > 0) await politeDelay(2500);
    let detail;
    attempted++;
    node.sub("linkedin", "attempted");
    try {
      detail = await fetchDetail(job.external_id);
    } catch (error) {
      if (error instanceof RateLimitedError) {
        rateLimited = true;
        progress(`LinkedIn rate limit hit after ${i} job(s). Run again later to continue.`);
        break;
      }
      errors++;
      node.error(`LinkedIn ${job.external_id}: ${(error as Error).message}`);
      progress(`  ! ${job.company} — ${(error as Error).message}`);
      continue;
    }
    if (!detail) {
      missing++;
      node.sub("linkedin", "missing");
      progress(`  - ${job.company} · ${job.title}: posting not found`);
      continue;
    }

    const patch: Partial<JobRow> = {
      description_html: detail.descriptionHtml || job.description_html,
      description_text: detail.descriptionText || job.description_text,
      applicants: detail.applicants ?? job.applicants,
      seniority: detail.seniority ?? job.seniority,
      employment_type: detail.employmentType ?? job.employment_type,
      industries: detail.industries ?? job.industries,
      job_function: detail.jobFunction ?? job.job_function,
      company_url: job.company_url ?? detail.companyUrl,
      location: job.location ?? detail.location,
      posted_at: job.posted_at ?? detail.postedAt,
    };
    if (job.apply_type === "unknown" && detail.applyType !== "unknown") patch.apply_type = detail.applyType;
    await repo.updateJob(job.id, patch);

    if (detail.closed) {
      closed++;
      node.sub("linkedin", "closed");
      await repo.updateJob(job.id, { filter_reason: "LinkedIn: no longer accepting applications" });
      // The job was read minutes ago: one that was sent meanwhile keeps its stage.
      const now = await repo.getJob(job.id);
      if (now && ["new", "shortlisted", "ready"].includes(now.stage)) await changeStage(job.id, "skipped", "Closed on LinkedIn (no longer accepting applications)");
    }
    updated++;
    node.sub("linkedin", "updated");
    node.job(job.id);
    progress(`  ✓ ${job.company} · ${job.title}: ${detail.postedAgo ?? "no date"}${detail.closed ? " · CLOSED" : ""}`);
  }
  progress(`Done. Updated ${updated}, closed ${closed}, not found ${missing}.`);
  const result: EnrichLinkedinResult = { attempted, updated, closed, missing, rateLimited };
  node.state(errors > 0 || rateLimited ? "warn" : "done", rateLimited ? "LinkedIn rate-limited" : undefined, { linkedin: result });
  return result;
}

export interface EnrichAdsOptions {
  limit: number;
  /** Include skipped jobs. */
  all?: boolean;
  /** Just this job. */
  onlyId?: number | null;
  /** Default: every full-ad source. */
  sources?: string[];
}

export interface EnrichAdsResult {
  attempted: number;
  updated: number;
  closed: number;
  failed: number;
}

/**
 * Fetch the full ad for JobStreet and Glints jobs that only have the search-card teaser. Call it
 * inside `runAsOwner`. A `StopRequested` from the reporter propagates.
 */
export async function enrichAds(opts: EnrichAdsOptions, progress: Progress, reporter: Reporter = noopReporter): Promise<EnrichAdsResult> {
  const node = reporter.node("enrich");
  node.state("running");
  const { limit, all = false, onlyId = null } = opts;
  const sources = opts.sources ?? [...FULL_AD_SOURCES];
  const db = getDb();
  const [owner] = await db<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Sign in once first.");
  const jobs = await db<FullAdJob[]>`
    select id, source, stage, external_id, url, employment_type, salary, job_function from jobs
    where owner_id = ${owner.id} and source = any(${sources})
      and (${onlyId}::int is not null and id = ${onlyId}
           or ${onlyId}::int is null and coalesce(description_html, '') not like ${FULL_AD_LIKE}
              and (${all} or stage <> 'skipped'))
    order by scraped_at desc limit ${limit}`;
  progress(`${jobs.length} jobs to fetch (${sources.join(", ")})`);
  node.sub("ads", "attempted", jobs.length);
  const res = await enrichFullAds(
    jobs,
    (m) => {
      progress(m);
      node.progress(m);
    },
    () => reporter.checkStop(),
  );
  if (res.updated) node.sub("ads", "updated", res.updated);
  if (res.closed) node.sub("ads", "closed", res.closed);
  if (res.failed) node.sub("ads", "failed", res.failed);
  const result: EnrichAdsResult = { attempted: jobs.length, ...res };
  node.state(res.failed > 0 ? "warn" : "done", undefined, { ads: result });
  return result;
}
