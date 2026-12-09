/**
 * One command for a full job hunt: everything you would otherwise run by hand.
 *
 *   1. Start Docker if it is off and wait for the local Supabase database.
 *   2. Scrape every enabled source (LinkedIn, Glints, JobStreet, Kalibrr, remote boards,
 *      web search, plus Threads posts). JobStreet falls back to headless Chrome on HTTP 403.
 *   3. Re-check the jobs found in this run (closed postings, age, filters) with `pnpm refilter`,
 *      then fill in descriptions that could not be fetched (`enrich:linkedin`, `enrich:ads`).
 *   4. Rate the new jobs with Claude (skipped if the Claude CLI is logged out or the
 *      worker is already rating).
 *   5. Print what is new: count per source and the best matches.
 *
 * Usage:
 *   pnpm hunt                        all of the above, jobs from the last week
 *   pnpm hunt --within day           only jobs posted in the last day (also 6h, month…)
 *   pnpm hunt --no-score             skip the Claude rating
 *   pnpm hunt --no-refilter          skip re-checking postings
 *   pnpm hunt --top 20               how many best matches to print (default 15)
 *   pnpm hunt -- <scrape flags>      anything after "--" goes to `pnpm scrape` as is,
 *                                    e.g. pnpm hunt -- --only jobstreet,glints
 *
 * Firecrawl (paid credits) stays as saved in Settings; this script never turns it on.
 */
import { execFileSync, spawnSync } from "node:child_process";
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd());

const args = process.argv.slice(2);
const dashdash = args.indexOf("--");
const own = dashdash === -1 ? args : args.slice(0, dashdash);
const scrapeExtra = dashdash === -1 ? [] : args.slice(dashdash + 1);
const flag = (name: string) => own.includes(name);
const value = (name: string, fallback: string) => {
  const i = own.indexOf(name);
  if (i === -1) return fallback;
  const v = own[i + 1];
  if (!v || v.startsWith("--")) throw new Error(`${name} needs a value, e.g. ${name} ${fallback}`);
  return v;
};
const within = value("--within", "week");
const top = Number(value("--top", "15")) || 15;

const t0 = Date.now();
const clock = () => new Date().toTimeString().slice(0, 8);
const step = (n: number, msg: string) => console.log(`\n[${clock()}] ── ${n}/5 ${msg}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function dockerUp() {
  try {
    execFileSync("docker", ["info"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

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
      console.log("Database is up.");
      return;
    } catch {
      if (i === 1) console.log("Waiting for the local Supabase database…");
      await sleep(3000);
    }
  }
  throw new Error("The database did not come up in 90s. Check `docker ps` for the *_trackjob_local containers.");
}

function run(cmd: string, cmdArgs: string[]) {
  const res = spawnSync(cmd, cmdArgs, { stdio: "inherit", cwd: process.cwd(), env: process.env });
  return res.status === 0;
}

function claudeLoggedIn() {
  const res = spawnSync(process.env.CLAUDE_CLI_PATH || "claude", ["auth", "status"], { encoding: "utf8", timeout: 20_000 });
  return res.status === 0 && !/not logged in|logged out/i.test(`${res.stdout}${res.stderr}`);
}

async function main() {
  step(1, "Database");
  await ensureDatabase();
  const { getDb, closeDb } = await import("../lib/db");
  const db = getDb();
  const [owner] = await db<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Open TrackJob once so the dev user is created.");
  const since = new Date(t0).toISOString();

  try {
    step(2, `Scrape all sources (posted within ${within})`);
    const scrapeArgs = ["--within", within, ...(scrapeExtra.some((a) => a === "--only" || a === "--linkedin") ? [] : ["--threads"]), ...scrapeExtra];
    if (!run("pnpm", ["-s", "scrape", ...scrapeArgs])) {
      // A LinkedIn 429 stops the whole scrape before the other sources run: run those on their own.
      if (scrapeArgs.includes("--linkedin") || scrapeArgs.includes("--no-linkedin") || scrapeArgs.includes("--only")) {
        console.log("Scrape ended with an error; continuing with what was saved.");
      } else {
        console.log(`[${clock()}] Scrape stopped (often LinkedIn HTTP 429). Running the other sources without LinkedIn…`);
        if (!run("pnpm", ["-s", "scrape", "--no-linkedin", ...scrapeArgs])) console.log("Other sources ended with an error; continuing with what was saved.");
      }
    }

    if (flag("--no-refilter")) step(3, "Re-check postings: skipped (--no-refilter)");
    else {
      const hours = Math.max(1, Math.ceil((Date.now() - t0) / 3_600_000) + 1);
      step(3, `Re-check jobs found in the last ${hours}h (closed, too old, filtered)`);
      if (!run("pnpm", ["-s", "refilter", "--since-hours", String(hours)])) console.log("Refilter ended with an error; continuing.");
    }
    // Ads whose full text could not be fetched during the scrape (LinkedIn 429, a JobStreet/Glints page timeout).
    console.log(`[${clock()}] Filling in missing job descriptions…`);
    if (!run("pnpm", ["-s", "enrich:linkedin"])) console.log("LinkedIn descriptions: ended with an error; continuing.");
    if (!run("pnpm", ["-s", "enrich:ads", "--limit", "100"])) console.log("JobStreet/Glints descriptions: ended with an error; continuing.");

    const newIds = (await db<{ id: number }[]>`
      select id from jobs where owner_id = ${owner.id} and scraped_at >= ${since} and stage = 'new' and filter_reason is null and score is null order by id`).map((r) => r.id);

    if (flag("--no-score")) step(4, "Rate with Claude: skipped (--no-score)");
    else if (!newIds.length) step(4, "Rate with Claude: nothing new to rate");
    else {
      step(4, `Rate ${newIds.length} new jobs with Claude`);
      const [busy] = await db<{ id: number }[]>`select id from tasks where type in ('score','pipeline') and status in ('queued','running') limit 1`;
      if (busy) console.log(`The worker is already rating (task #${busy.id}); it will pick these up. Progress shows in the app.`);
      else if (!claudeLoggedIn()) console.log("Skipped: the Claude CLI is not logged in. Run `claude auth login`, then press Rate in the app.");
      else {
        const { runAsOwner } = await import("../lib/auth");
        const { scoreJobs } = await import("../lib/pipeline");
        const { formatDuration, taskProgress } = await import("../lib/task-progress");
        const started = new Date().toISOString();
        let lastPrint = 0;
        const res = await runAsOwner(owner.id, () =>
          scoreJobs((msg) => {
            const v = taskProgress(msg, started);
            if (Date.now() - lastPrint < 5000 && v.done !== v.total) return;
            lastPrint = Date.now();
            const eta = v.etaMs !== null ? ` · ~${formatDuration(v.etaMs)} left` : "";
            console.log(`[${clock()}] ${msg}${v.percent !== null ? ` (${v.percent}%)` : ""}${eta}`);
          }, newIds),
        );
        console.log(`Rated ${res.scored}, failed ${res.failed}.`);
      }
    }

    step(5, "What's new");
    const perSource = await db<{ source: string; n: number }[]>`
      select source, count(*)::int as n from jobs
      where owner_id = ${owner.id} and scraped_at >= ${since} and filter_reason is null and stage in ('new','shortlisted')
      group by source order by n desc`;
    const total = perSource.reduce((a, r) => a + r.n, 0);
    console.log(total ? `${total} new jobs: ${perSource.map((r) => `${r.source} ${r.n}`).join(", ")}` : "No new jobs this run.");

    const best = await db<{ id: number; title: string; company: string; location: string; score: number | null; source: string }[]>`
      select id, title, company, location, score, source from jobs
      where owner_id = ${owner.id} and scraped_at >= ${since} and filter_reason is null and stage in ('new','shortlisted')
      order by score desc nulls last, posted_at desc nulls last limit ${top}`;
    if (best.length) {
      console.log(best.some((b) => b.score !== null) ? "\nBest matches:" : "\nNewest (not rated yet):");
      const appUrl = process.env.TRACKJOB_APP_URL_LOCAL || "http://127.0.0.1:3000";
      for (const b of best) {
        console.log(`  ${b.score !== null ? String(b.score).padStart(3) : "  –"}  ${b.title} — ${b.company} · ${b.location} [${b.source}]  ${appUrl}/jobs/${b.id}`);
      }
    }
    console.log(`\nDone in ${Math.round((Date.now() - t0) / 60000)} min. Open ${process.env.TRACKJOB_APP_URL_LOCAL || "http://127.0.0.1:3000"}/jobs for the full list.`);
  } finally {
    await closeDb();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
