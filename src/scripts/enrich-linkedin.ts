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
import { readFlags } from "../lib/cli-flags";
import { closeDb, getDb } from "../lib/db";
import { enrichLinkedin } from "../lib/enrich";
import { busyMessage, runIdFromEnv, withRun } from "../lib/hunt/lifecycle";
import { RunBusyError } from "../lib/hunt/store";

nextEnv.loadEnvConfig(process.cwd());

async function main() {
  const all = !!readFlags(process.argv.slice(2), { switches: ["--all"] })["--all"];
  const sql = getDb();
  const [owner] = await sql<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Sign in once first.");

  const log = (m: string) => console.log(m);
  // Inside a hunt (HUNT_RUN_ID set) report into that run; on its own, start a terminal run.
  await runAsOwner(owner.id, () => withRun({ kind: "enrich", origin: "terminal", params: { all }, attachTo: runIdFromEnv() }, (r) => enrichLinkedin({ all }, log, r), log));
}

main()
  .catch((error) => {
    if (error instanceof RunBusyError) console.log(busyMessage(error.run));
    else console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
