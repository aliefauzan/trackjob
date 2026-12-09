/**
 * Fill in LinkedIn jobs that were added by hand or by a seed file (no detail
 * page fetched yet): description, posting date, applicants, apply type.
 * Postings LinkedIn marks "No longer accepting applications" move to Skipped.
 *
 * Usage: pnpm enrich:linkedin [--all]
 *   default: only jobs with no description or no posting date
 *   --all:   re-check every open LinkedIn job (new / shortlisted / ready)
 *
 * Uses LinkedIn's public guest pages (no login), one request every ~3 s.
 * Safe to stop and re-run.
 */
import nextEnv from "@next/env";
import { runAsOwner } from "../lib/auth";
import { closeDb, getDb } from "../lib/db";
import * as repo from "../lib/repo";
import { fetchDetail, politeDelay, RateLimitedError } from "../lib/scraper/linkedin";
import type { JobRow } from "../lib/types";

nextEnv.loadEnvConfig(process.cwd());

const all = process.argv.includes("--all");

async function main() {
  const sql = getDb();
  const [owner] = await sql<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Sign in once first.");

  await runAsOwner(owner.id, async () => {
    const jobs = (await repo.listJobs({ stages: ["new", "shortlisted", "ready"], limit: 2000 }))
      .filter((j) => j.source === "linkedin" && /^\d+$/.test(j.external_id))
      .filter((j) => all || !j.description_text || !j.posted_at);
    console.log(`${jobs.length} LinkedIn job(s) to check.`);

    let updated = 0;
    let closed = 0;
    let missing = 0;
    for (const [i, job] of jobs.entries()) {
      if (i > 0) await politeDelay(2500);
      let detail;
      try {
        detail = await fetchDetail(job.external_id);
      } catch (error) {
        if (error instanceof RateLimitedError) {
          console.log(`LinkedIn rate limit hit after ${i} job(s). Run again later to continue.`);
          break;
        }
        console.log(`  ! ${job.company} — ${(error as Error).message}`);
        continue;
      }
      if (!detail) {
        missing++;
        console.log(`  - ${job.company} · ${job.title}: posting not found`);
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
        await repo.updateJob(job.id, { filter_reason: "LinkedIn: no longer accepting applications" });
        await repo.setStage(job.id, "skipped", "Closed on LinkedIn (no longer accepting applications)");
      }
      updated++;
      console.log(`  ✓ ${job.company} · ${job.title}: ${detail.postedAgo ?? "no date"}${detail.closed ? " · CLOSED" : ""}`);
    }
    console.log(`Done. Updated ${updated}, closed ${closed}, not found ${missing}.`);
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
