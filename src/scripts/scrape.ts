/**
 * Run "Search now" from the terminal, without the web app or worker:
 * every enabled source in Settings → Job sources, same filters and dedupe.
 *
 * Usage:
 *   pnpm scrape                          every enabled source, saved settings
 *   pnpm scrape --linkedin               LinkedIn only
 *   pnpm scrape --no-linkedin            every other source, not LinkedIn
 *   pnpm scrape --threads                also search Threads posts (free web search, no login)
 *   pnpm scrape --kw "Golang,iOS"        keywords for the other sources (replaces the saved ones)
 *   pnpm scrape --only threads,glints    only these of the other sources
 *                                        (threads, web, glints, jobstreet, kalibrr, remote, gigs,
 *                                        ats = company career boards, boards = Dealls, Tech in Asia,
 *                                        Karirhub, MyCareersFuture)
 *   pnpm scrape --gigs                   also founders' hiring posts (LinkedIn posts, Reddit, n8n forum)
 *   pnpm scrape --within day             posted in the last day|week|month|any (LinkedIn f_TPR)
 *   pnpm scrape --within 6h              posted in the last N hours (LinkedIn only; 1h, 6h, 24h…)
 *   pnpm scrape --pages 4                pages per LinkedIn query (10 jobs each)
 *   pnpm scrape --q "Golang@Indonesia"   search these instead of the saved queries
 *                                        (repeatable; add "@remote" for remote only,
 *                                        e.g. "Backend Engineer@Worldwide@remote")
 * Flags only change this run; saved settings stay as they are.
 */
import { pathToFileURL } from "node:url";
import nextEnv from "@next/env";
import { runAsOwner } from "../lib/auth";
import { errorText } from "../lib/cli-flags";
import { closeDb, getDb } from "../lib/db";
import { busyMessage, runIdFromEnv, withRun } from "../lib/hunt/lifecycle";
import { parseArgs, resolveScrapeOverrides } from "../lib/hunt/scrape-args";
import { RunBusyError } from "../lib/hunt/store";
import { emptyScrapeStats, scrape } from "../lib/pipeline";

nextEnv.loadEnvConfig(process.cwd());

export { parseArgs };

async function main() {
  const argv = process.argv.slice(2);
  parseArgs(argv); // bad flags fail before anything starts
  const [owner] = await getDb()<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Sign in once first.");
  const log = (m: string) => console.log(`${new Date().toTimeString().slice(0, 8)} ${m}`);
  await runAsOwner(owner.id, () => scrapeAsRun(argv, log, (m) => console.log(m)));
}

/**
 * One terminal scrape as a hunt run. Inside `pnpm hunt` (HUNT_RUN_ID set) it reports into that run;
 * on its own it starts a terminal run. Prints `Done: {…}` with what was saved, also after a stop.
 */
export async function scrapeAsRun(argv: string[], log: (m: string) => void, print: (m: string) => void) {
  const stats = emptyScrapeStats();
  await withRun({ kind: "scrape", origin: "terminal", params: { argv }, attachTo: runIdFromEnv() }, async (r) => scrape(log, await resolveScrapeOverrides(argv), r, stats), print);
  print(`Done: ${JSON.stringify(stats)}`);
}

// Run only when started as a script, not when a test imports parseArgs.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
  .catch((error) => {
    if (error instanceof RunBusyError) console.log(busyMessage(error.run));
    else console.error(errorText(error));
    process.exitCode = 1;
  })
  .finally(() => closeDb());
