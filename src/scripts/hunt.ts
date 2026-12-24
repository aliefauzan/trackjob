/**
 * One command for a full job hunt: everything you would otherwise run by hand.
 *
 *   1. Start Docker if it is off and wait for the local Supabase database.
 *   2. Scrape every enabled source (LinkedIn, Glints, JobStreet, Kalibrr, remote boards,
 *      web search, plus Threads posts). JobStreet falls back to headless Chrome on HTTP 403.
 *   3. Re-check the jobs found in this run (closed postings, age, filters) with `pnpm refilter`,
 *      then fill in descriptions that could not be fetched (`enrich:linkedin`, `enrich:ads`).
 *   4. Rate the new jobs with your AI assistant (skipped if its CLI is logged out or the
 *      worker is already rating).
 *   5. Print what is new: count per source and the best matches.
 *
 * Usage:
 *   pnpm hunt                        all of the above, jobs from the last week
 *   pnpm hunt --within day           only jobs posted in the last day (also 6h, month…)
 *   pnpm hunt --no-score             skip the AI rating
 *   pnpm hunt --no-refilter          skip re-checking postings
 *   pnpm hunt --top 20               how many best matches to print (default 15)
 *   pnpm hunt -- <scrape flags>      anything after "--" goes to `pnpm scrape` as is,
 *                                    e.g. pnpm hunt -- --only jobstreet,glints
 *
 * Firecrawl (paid credits) stays as saved in Settings; this script never turns it on.
 *
 * The steps run in this process (src/lib/hunt/run.ts, the same code as the worker's `hunt` task)
 * and report to the Hunt page as a terminal run. Only one hunt runs at a time: if another is
 * running (button, schedule or terminal) this prints why and exits 1. Stop on the Hunt page (or
 * Ctrl-C) ends it after the current step and still prints what was saved. A second Ctrl-C, or
 * SIGTERM, closes the run as stopped and quits at once.
 */
import { execFileSync, spawnSync } from "node:child_process";
import nextEnv from "@next/env";
import { localAppUrl } from "../lib/local-stack";

nextEnv.loadEnvConfig(process.cwd());

const t0 = Date.now();
const clock = () => new Date().toTimeString().slice(0, 8);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function dockerUp() {
  try {
    execFileSync("docker", ["info"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** Starts Docker if it is off and waits for the local database. "Database is up." comes from the hunt's first step. */
async function ensureDatabase() {
  if (!dockerUp()) {
    console.log("Docker is off. Opening Docker Desktop…");
    spawnSync("open", ["-a", "Docker"]);
    for (let i = 0; i < 60 && !dockerUp(); i++) await sleep(3000);
    if (!dockerUp()) throw new Error("Docker did not start within 3 minutes. Open Docker Desktop and run again.");
  }
  const { getDb } = await import("../lib/db");
  for (let i = 1; i <= 30; i++) {
    try {
      await getDb()`select 1`;
      return;
    } catch {
      if (i === 1) console.log("Waiting for the local Supabase database…");
      await sleep(3000);
    }
  }
  throw new Error("The database did not come up in 90s. Check `docker ps` for the *_trackjob_local containers.");
}

async function main() {
  const { parseHuntArgs, runHunt } = await import("../lib/hunt/run");
  const options = parseHuntArgs(process.argv.slice(2));
  // Step 1's header prints before Docker/database waits, as before; the hunt's own copy is skipped.
  console.log(`\n[${clock()}] ── 1/5 Database`);
  await ensureDatabase();
  const { getDb, closeDb } = await import("../lib/db");
  const { runAsOwner } = await import("../lib/auth");
  const { acquireRun, finishRun, requestStop, RunBusyError } = await import("../lib/hunt/store");
  const { busyMessage, stopSignalHandler } = await import("../lib/hunt/lifecycle");
  const { dbReporter } = await import("../lib/hunt/reporter");
  try {
    const [owner] = await getDb()<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
    if (!owner) throw new Error("No user found. Open TrackJob once so the dev user is created.");
    await runAsOwner(owner.id, async () => {
      let run;
      try {
        run = await acquireRun("hunt", "terminal", { options });
      } catch (e) {
        if (e instanceof RunBusyError) {
          console.log(busyMessage(e.run));
          process.exitCode = 1;
          return;
        }
        throw e;
      }
      const reporter = dbReporter(run.id);
      let ended = false;
      // Ctrl-C asks the run to stop at its next checkpoint, like Stop on the Hunt page; a second
      // Ctrl-C (or SIGTERM) closes the run as stopped and quits.
      const onSignal = stopSignalHandler({
        requestStop: () => runAsOwner(owner.id, () => requestStop(run.id)),
        flush: () => reporter.flush(),
        finishStopped: () => (ended ? Promise.resolve() : runAsOwner(owner.id, () => finishRun(run.id, "stopped", { note: "quit from the terminal" }))),
        log: (m) => console.log(m),
        exit: (code) => process.exit(code),
      });
      process.on("SIGINT", () => void onSignal("SIGINT"));
      process.on("SIGTERM", () => void onSignal("SIGTERM"));
      let headerSkipped = false;
      const print = (m: string) => {
        if (!headerSkipped && / ── 1\/5 Database$/.test(m)) {
          headerSkipped = true;
          return;
        }
        console.log(m);
      };
      try {
        await runHunt(options, print, reporter, { origin: "terminal" });
      } finally {
        ended = true;
      }
      console.log(`\nDone in ${Math.round((Date.now() - t0) / 60000)} min. Open ${localAppUrl()}/jobs for the full list.`);
    });
  } finally {
    await closeDb();
  }
}

// A stray rejection inside a scraper must not kill the whole hunt (the steps run in this process).
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled error (the hunt goes on):", reason instanceof Error ? reason.stack ?? reason.message : reason);
});

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
