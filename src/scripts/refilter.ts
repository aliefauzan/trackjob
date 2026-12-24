/**
 * Re-check jobs already in the database that are still waiting for you
 * (Not reviewed and Best matches), and move to Skipped the ones that are:
 *   - posted more than N days ago (default 30),
 *   - closed: LinkedIn "No longer accepting applications", Glints "This job was closed",
 *     JobStreet "This job is no longer advertised", or the posting is gone,
 *   - caught by the current filters in Settings (title words, seniority, years asked…),
 *   - Threads posts that are not tech job ads in Indonesian or English.
 * Threads posts without a date get one from their post ID first.
 * Jobs you tailored, applied to or are interviewing for are never touched.
 *
 * Usage:
 *   pnpm refilter                    every check
 *   pnpm refilter --days 14          age limit in days
 *   pnpm refilter --no-open          skip opening postings (age and filters only)
 *   pnpm refilter --no-linkedin      open Glints/JobStreet/Kalibrr postings, not LinkedIn
 *   pnpm refilter --since-hours 6    only jobs found in the last N hours
 *   pnpm refilter --dry              report without changing anything
 */
import nextEnv from "@next/env";
import { readFlags, wholeNumber } from "../lib/cli-flags";
import { closeDb, getDb } from "../lib/db";
import { runAsOwner } from "../lib/auth";
import { busyMessage, runIdFromEnv, withRun } from "../lib/hunt/lifecycle";
import { RunBusyError } from "../lib/hunt/store";
import { refilterJobs } from "../lib/refilter";

nextEnv.loadEnvConfig(process.cwd());

async function main() {
  const flags = readFlags(process.argv.slice(2), { values: ["--days", "--since-hours"], switches: ["--no-open", "--no-linkedin", "--dry"] });
  const days = wholeNumber(flags, "--days", 30);
  const dry = !!flags["--dry"];
  const open = !flags["--no-open"];
  const checkLinkedin = !flags["--no-linkedin"];
  const sinceHours = wholeNumber(flags, "--since-hours", 0);
  const sql = getDb();
  const [owner] = await sql<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Sign in once first.");

  const opts = { days, sinceHours, dry, open, checkLinkedin };
  const log = (m: string) => console.log(m);
  // Inside a hunt (HUNT_RUN_ID set) report into that run; on its own, start a terminal run.
  await runAsOwner(owner.id, () => withRun({ kind: "refilter", origin: "terminal", params: opts, attachTo: runIdFromEnv() }, (r) => refilterJobs(opts, log, r), log));
}

main()
  .catch((e) => {
    if (e instanceof RunBusyError) console.log(busyMessage(e.run));
    else console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
