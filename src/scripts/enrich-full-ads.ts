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
import { enrichAds } from "../lib/enrich";
import { busyMessage, runIdFromEnv, withRun } from "../lib/hunt/lifecycle";
import { RunBusyError } from "../lib/hunt/store";
import { FULL_AD_SOURCES } from "../lib/scraper/full-ads";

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
  let last = 0;
  // Inside a hunt (HUNT_RUN_ID set) report into that run; on its own, start a terminal run.
  const params = { limit, all, onlyId, sources };
  const out = await runAsOwner(owner.id, () =>
    withRun(
      { kind: "enrich", origin: "terminal", params, attachTo: runIdFromEnv() },
      (r) =>
        enrichAds(params, (m) => {
          // The "N jobs to fetch" line is plain; the per-job ticks are timestamped and printed every 5 s.
          if (/^\d+ jobs to fetch \(/.test(m)) return console.log(m);
          if (Date.now() - last > 5000 || !m.startsWith("Full job ads")) {
            last = Date.now();
            console.log(`${new Date().toTimeString().slice(0, 8)} ${m}`);
          }
        }, r),
      (m) => console.log(m),
    ),
  );
  if (out.result) console.log(`Done: ${JSON.stringify({ updated: out.result.updated, closed: out.result.closed, failed: out.result.failed })}`);
}

main()
  .catch((e) => {
    if (e instanceof RunBusyError) console.log(busyMessage(e.run));
    else console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
