/**
 * Fetch the full ad for JobStreet and Glints jobs that only have the search-card teaser
 * (JobStreet also gets the employer questions). New jobs get this during `pnpm scrape`;
 * this fills in older ones.
 *
 * Usage:
 *   pnpm enrich:ads                   jobs you have not skipped, both sources
 *   pnpm enrich:ads --source glints   one source (jobstreet or glints)
 *   pnpm enrich:ads --all             skipped ones too
 *   pnpm enrich:ads --limit 20        at most N jobs, newest first
 *   pnpm enrich:ads --id 3054         just this job
 */
import nextEnv from "@next/env";
import { closeDb, getDb } from "../lib/db";
import { runAsOwner } from "../lib/auth";
import { enrichFullAds, FULL_AD_LIKE, FULL_AD_SOURCES, type FullAdJob } from "../lib/scraper/full-ads";

nextEnv.loadEnvConfig(process.cwd());

async function main() {
  const argv = process.argv.slice(2);
  const opt = (name: string) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const all = argv.includes("--all");
  const limit = Number(opt("--limit") ?? 10_000);
  const onlyId = opt("--id") ? Number(opt("--id")) : null;
  const sources = opt("--source") ? [opt("--source")!] : [...FULL_AD_SOURCES];
  const bad = sources.filter((s) => !(FULL_AD_SOURCES as readonly string[]).includes(s));
  if (bad.length) throw new Error(`--source takes ${FULL_AD_SOURCES.join(" or ")}`);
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
  console.log(`${jobs.length} jobs to fetch (${sources.join(", ")})`);
  let last = 0;
  const res = await runAsOwner(owner.id, () =>
    enrichFullAds(jobs, (m) => {
      if (Date.now() - last > 5000 || !m.startsWith("Full job ads")) {
        last = Date.now();
        console.log(`${new Date().toTimeString().slice(0, 8)} ${m}`);
      }
    }),
  );
  console.log(`Done: ${JSON.stringify(res)}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
