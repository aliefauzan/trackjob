/**
 * One job hunt, the same from `pnpm hunt` and the worker's `hunt` task:
 *   start (database) → scrape every source → re-check this run's jobs → fill in descriptions →
 *   rate this run's new jobs with the AI assistant → shortlist (what is new, best matches).
 * Progress lines are the lines `pnpm hunt` prints. Must run inside `runAsOwner`.
 * Firecrawl (paid credits) stays as saved in Settings; nothing here turns it on.
 */
import { currentOwnerId } from "../auth";
import { getDb } from "../db";
import { enrichAds, enrichLinkedin } from "../enrich";
import { ASSISTANTS } from "../llm/assistant-info";
import { localAppUrl } from "../local-stack";
import { activeAssistant, checkAssistant } from "../llm/assistants";
import { scoreJobs, scrape, type ScrapeStats } from "../pipeline";
import { expireStaleJobs } from "../filters";
import { refilterJobs } from "../refilter";
import { formatDuration, taskProgress } from "../task-progress";
import { stoppedLine, stoppedNote, trackStates, type TrackedReporter } from "./lifecycle";
import { StopRequested, type Reporter } from "./reporter";
import { parseArgs, resolveScrapeOverrides } from "./scrape-args";
import { finishRun } from "./store";
import type { NodeId, RunOrigin, RunStatus, StopReason } from "./types";

type Progress = (msg: string) => void;

export interface HuntOptions {
  within: string;
  score: boolean;
  refilter: boolean;
  top: number;
  /** `pnpm scrape` flags (what came after `--`). */
  scrapeExtra: string[];
}

export const DEFAULT_HUNT_OPTIONS: HuntOptions = { within: "week", score: true, refilter: true, top: 15, scrapeExtra: [] };

export interface HuntBest {
  id: number;
  title: string;
  company: string;
  location: string | null;
  score: number | null;
  source: string;
}

export interface HuntSummary {
  status: RunStatus;
  perSource: Record<string, number>;
  best: HuntBest[];
}

const HUNT_FLAGS = ["--within", "--top", "--no-score", "--no-refilter"];

/**
 * `pnpm hunt` flags: --within, --top, --no-score, --no-refilter; everything after `--` goes to scrape.
 * A wrong flag fails here: a hunt takes half an hour, and "--only threads" without the `--` searched every site.
 */
export function parseHuntArgs(argv: string[]): HuntOptions {
  const dashdash = argv.indexOf("--");
  const own = dashdash === -1 ? argv : argv.slice(0, dashdash);
  const scrapeExtra = dashdash === -1 ? [] : argv.slice(dashdash + 1);
  const value = (name: string, fallback: string) => {
    const i = own.indexOf(name);
    if (i === -1) return fallback;
    const v = own[i + 1];
    if (!v || v.startsWith("--")) throw new Error(`${name} needs a value, e.g. ${name} ${fallback}`);
    return v;
  };
  for (const [i, a] of own.entries()) {
    if (HUNT_FLAGS.includes(a) || (i > 0 && ["--within", "--top"].includes(own[i - 1]))) continue;
    throw new Error(`Unknown flag: ${a}. pnpm hunt takes ${HUNT_FLAGS.join(", ")}. Flags of pnpm scrape go after "--", e.g. pnpm hunt -- --only threads`);
  }
  const top = Number(value("--top", String(DEFAULT_HUNT_OPTIONS.top)));
  if (!Number.isInteger(top) || top < 1) throw new Error("--top must be a whole number, 1 or more");
  const options: HuntOptions = {
    within: value("--within", DEFAULT_HUNT_OPTIONS.within),
    score: !own.includes("--no-score"),
    refilter: !own.includes("--no-refilter"),
    top,
    scrapeExtra,
  };
  parseArgs(huntScrapeArgs(options));
  return options;
}

/** The scrape flags a hunt uses: Threads is on unless the run is narrowed with --only / --linkedin. */
export function huntScrapeArgs(opts: HuntOptions): string[] {
  const narrowed = opts.scrapeExtra.some((a) => a === "--only" || a === "--linkedin");
  return ["--within", opts.within, ...(narrowed ? [] : ["--threads"]), ...opts.scrapeExtra];
}

const clock = () => new Date().toTimeString().slice(0, 8);
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const STEPS: NodeId[] = ["refilter", "enrich", "rate", "shortlist"];

/**
 * `enrich:linkedin` then `enrich:ads --limit 100`. Each sets the `enrich` node running→done; the
 * final state is set here after both: done, warn if either had errors or a rate limit, failed if both threw.
 */
export async function runEnrich(progress: Progress, reporter: Reporter): Promise<void> {
  const t = trackStates(reporter);
  const node = t.node("enrich");
  let warn = false;
  let thrown = 0;
  const notes: string[] = [];
  const half = async (label: string, run: () => Promise<unknown>) => {
    try {
      await run();
      if (t.statuses.get("enrich") === "warn") {
        warn = true;
        notes.push(`${label}: some failed`);
      }
    } catch (e) {
      if (e instanceof StopRequested) throw e;
      thrown++;
      node.error(`${label}: ${errorText(e).slice(0, 200)}`);
      progress(errorText(e));
      progress(`${label}: ended with an error; continuing.`);
      notes.push(`${label}: error`);
    }
  };
  await half("LinkedIn descriptions", () => enrichLinkedin({ all: false }, progress, t));
  await t.checkStop();
  let last = 0;
  await half("JobStreet/Glints descriptions", async () => {
    const res = await enrichAds({ limit: 100 }, (m) => {
      // As `pnpm enrich:ads` prints it: the "N jobs to fetch" line plain, per-job ticks timestamped every 5 s.
      if (/^\d+ jobs to fetch \(/.test(m)) return progress(m);
      if (Date.now() - last > 5000 || !m.startsWith("Full job ads")) {
        last = Date.now();
        progress(`${clock()} ${m}`);
      }
    }, t);
    progress(`Done: ${JSON.stringify({ updated: res.updated, closed: res.closed, failed: res.failed })}`);
  });
  node.state(thrown === 2 ? "failed" : warn || thrown ? "warn" : "done", notes.join("; ") || undefined);
}

/** Reports `e` on every node still running and closes them as `failed`. */
function failOpen(t: TrackedReporter, e: unknown) {
  const msg = errorText(e).slice(0, 200);
  for (const [id, s] of t.statuses) if (s === "running" || s === "queued") t.node(id).error(msg);
  t.closeOpen("failed", msg);
}

/** A step that threw: its node (and any node it left running) ends `failed` with the error. */
function stepFailed(t: TrackedReporter, id: NodeId, e: unknown) {
  const msg = errorText(e).slice(0, 200);
  const open = t.statuses.get(id) === "running" || t.statuses.get(id) === "queued";
  if (!open) t.node(id).error(msg);
  failOpen(t, e);
  if (t.statuses.get(id) !== "failed") t.node(id).state("failed", msg);
}

/** Scrape step: on an error (often a LinkedIn guest 429) the other sources run without LinkedIn, as before. */
async function scrapeStep(opts: HuntOptions, progress: Progress, t: TrackedReporter): Promise<ScrapeStats | null> {
  const args = huntScrapeArgs(opts);
  const once = async (argv: string[]) => {
    const stats = await scrape((m) => progress(`${clock()} ${m}`), await resolveScrapeOverrides(argv), t);
    progress(`Done: ${JSON.stringify(stats)}`);
    return stats;
  };
  const failed = (e: unknown) => {
    if (e instanceof StopRequested) throw e;
    progress(errorText(e));
    // The node that was scraping when it broke.
    failOpen(t, e);
  };
  try {
    return await once(args);
  } catch (e) {
    failed(e);
    if (args.includes("--linkedin") || args.includes("--no-linkedin") || args.includes("--only")) {
      progress("Scrape ended with an error; continuing with what was saved.");
      return null;
    }
    progress(`[${clock()}] Scrape stopped (often LinkedIn HTTP 429). Running the other sources without LinkedIn…`);
    try {
      return await once(["--no-linkedin", ...args]);
    } catch (e2) {
      failed(e2);
      progress("Other sources ended with an error; continuing with what was saved.");
      return null;
    }
  }
}

/** Rate step: this run's new unrated jobs, unless --no-score, the worker is already rating, or the assistant is logged out. */
async function rateStep(opts: HuntOptions, progress: Progress, t: TrackedReporter, owner: string, since: string, step: (n: number, msg: string) => void) {
  const sql = getDb();
  const node = t.node("rate");
  const assistant = await activeAssistant("light");
  const name = assistant ? ASSISTANTS[assistant].short : "AI";
  if (!opts.score) {
    step(4, `Rate with ${name}: skipped (--no-score)`);
    node.state("skipped", "--no-score");
    return null;
  }
  const newIds = (t.runId != null
    ? await sql<{ id: number }[]>`
      select id from jobs where owner_id = ${owner} and hunt_run_id = ${t.runId} and stage = 'new' and filter_reason is null and score is null order by id`
    : await sql<{ id: number }[]>`
      select id from jobs where owner_id = ${owner} and scraped_at >= ${since} and stage = 'new' and filter_reason is null and score is null order by id`
  ).map((r) => r.id);
  if (!newIds.length) {
    step(4, `Rate with ${name}: nothing new to rate`);
    node.state("done", "nothing new to rate");
    return null;
  }
  step(4, `Rate ${newIds.length} new jobs with ${name}`);
  // Not a rating of jobs you picked ("Nilai"): that one never gets to the jobs of this run.
  const [busy] = await sql<{ id: number }[]>`
    select id from tasks where owner_id = ${owner} and type in ('score','pipeline') and status in ('queued','running')
      and payload::jsonb -> 'jobIds' is null limit 1`;
  if (busy) {
    progress(`The worker is already rating (task #${busy.id}); it will pick these up. Progress shows in the app.`);
    node.state("skipped", `worker is already rating (task #${busy.id})`);
    return null;
  }
  if (assistant) {
    const { state, kind, detail } = await checkAssistant(assistant);
    if (state === "login") {
      progress(`Skipped: ${name} is not logged in. Run \`${ASSISTANTS[assistant].loginCommand}\`, then press Rate in the app.`);
      node.state("skipped", `${name} CLI is logged out`);
      return null;
    }
    if (kind === "missing" || kind === "disabled") {
      progress(`Skipped: ${detail}`);
      node.state("skipped", detail.slice(0, 200));
      return null;
    }
  }
  const started = new Date().toISOString();
  let lastPrint = 0;
  try {
    const res = await scoreJobs((msg) => {
      const v = taskProgress(msg, started);
      if (Date.now() - lastPrint < 5000 && v.done !== v.total) return;
      lastPrint = Date.now();
      const eta = v.etaMs !== null ? ` · ~${formatDuration(v.etaMs)} left` : "";
      progress(`[${clock()}] ${msg}${v.percent !== null ? ` (${v.percent}%)` : ""}${eta}`);
    }, newIds, t);
    progress(`Rated ${res.scored}, failed ${res.failed}.`);
    return res;
  } catch (e) {
    if (e instanceof StopRequested) throw e;
    progress(`Rating failed: ${errorText(e)}`);
    stepFailed(t, "rate", e);
    return null;
  }
}

/** What is new in this run: count per source and the best matches. Not the jobs that came in another way meanwhile. */
async function whatsNew(opts: HuntOptions, progress: Progress, owner: string, since: string, runId: number | null) {
  const sql = getDb();
  const mine = runId != null ? sql`hunt_run_id = ${runId}` : sql`scraped_at >= ${since}`;
  const rows = await sql<{ source: string; n: number }[]>`
    select source, count(*)::int as n from jobs
    where owner_id = ${owner} and ${mine} and filter_reason is null and stage in ('new','shortlisted')
    group by source order by n desc`;
  const total = rows.reduce((a, r) => a + r.n, 0);
  progress(total ? `${total} new jobs: ${rows.map((r) => `${r.source} ${r.n}`).join(", ")}` : "No new jobs this run.");
  const best = await sql<HuntBest[]>`
    select id, title, company, location, score, source from jobs
    where owner_id = ${owner} and ${mine} and filter_reason is null and stage in ('new','shortlisted')
    order by score desc nulls last, posted_at desc nulls last limit ${opts.top}`;
  if (best.length) {
    progress(best.some((b) => b.score !== null) ? "\nBest matches:" : "\nNewest (not rated yet):");
    const appUrl = localAppUrl();
    for (const b of best) {
      progress(`  ${b.score !== null ? String(b.score).padStart(3) : "  –"}  ${b.title} — ${b.company} · ${b.location ?? "location not stated"} [${b.source}]  ${appUrl}/jobs/${b.id}`);
    }
  }
  return { perSource: Object.fromEntries(rows.map((r) => [r.source, r.n])) as Record<string, number>, best: [...best], total };
}

/**
 * Runs one hunt and closes its run (when the reporter has one): `done`, `stopped` (a stop request:
 * remaining steps `skipped`, the summary still returned) or `failed` (rethrown). Nodes left
 * running are closed as `stopped` / `failed`.
 */
export async function runHunt(opts: HuntOptions, progress: Progress, reporter: Reporter, meta: { origin?: RunOrigin } = {}): Promise<HuntSummary> {
  const t = trackStates(reporter);
  const t0 = Date.now();
  const since = new Date(t0).toISOString();
  const step = (n: number, msg: string) => progress(`\n[${clock()}] ── ${n}/5 ${msg}`);
  let owner = "";
  let scraped: ScrapeStats | null = null;
  let rated: { scored: number; failed: number } | null = null;
  let summary: Awaited<ReturnType<typeof whatsNew>> | null = null;

  const finish = async (status: Exclude<RunStatus, "running">, extra: Record<string, unknown> = {}, reason?: StopReason) => {
    t.closeOpen(status === "stopped" ? "stopped" : "failed", status === "stopped" ? stoppedNote(reason) : undefined);
    for (const s of STEPS) if (!t.statuses.has(s)) t.node(s).state("skipped", status === "stopped" ? "hunt stopped" : status === "failed" ? "hunt failed" : undefined);
    await t.flush();
    // A run taken over by a newer one was already closed `failed`: leave it so.
    if (t.runId != null && reason !== "taken_over") {
      await finishRun(t.runId, status, { scrape: scraped, rated, perSource: summary?.perSource ?? {}, total: summary?.total ?? 0, best: summary?.best.map((b) => b.id) ?? [], ...extra });
    }
  };

  try {
    // 1. Database
    step(1, "Database");
    const start = t.node("start");
    start.state("running");
    await getDb()`select 1`;
    owner = await currentOwnerId();
    progress("Database is up.");
    start.state("done", undefined, {
      within: opts.within,
      flags: { score: opts.score, refilter: opts.refilter, scrapeExtra: opts.scrapeExtra },
      origin: meta.origin ?? null,
      database: "up",
    });
    await t.checkStop();

    // 2. Scrape
    step(2, `Scrape all sources (posted within ${opts.within})`);
    scraped = await scrapeStep(opts, progress, t);
    await t.checkStop();

    // 3. Re-check this run's jobs, then fill in missing descriptions.
    if (!opts.refilter) {
      step(3, "Re-check postings: skipped (--no-refilter)");
      t.node("refilter").state("skipped", "--no-refilter");
    } else {
      const hours = Math.max(1, Math.ceil((Date.now() - t0) / 3_600_000) + 1);
      step(3, `Re-check jobs found in the last ${hours}h (closed, too old, filtered)`);
      try {
        // Ads found earlier: too old by the setting, or their last day to apply has passed meanwhile.
        const expired = await expireStaleJobs();
        if (expired) progress(`Moved ${expired} old or closed job(s) to Skipped`);
        await refilterJobs({ days: 30, sinceHours: hours, dry: false, open: true, checkLinkedin: true, runId: t.runId }, progress, t);
      } catch (e) {
        if (e instanceof StopRequested) throw e;
        progress(errorText(e));
        stepFailed(t, "refilter", e);
        progress("Refilter ended with an error; continuing.");
      }
    }
    await t.checkStop();
    // Ads whose full text could not be fetched during the scrape (LinkedIn 429, a JobStreet/Glints page timeout).
    progress(`[${clock()}] Filling in missing job descriptions…`);
    try {
      await runEnrich(progress, t);
    } catch (e) {
      if (e instanceof StopRequested) throw e;
      progress(errorText(e));
      stepFailed(t, "enrich", e);
      progress("Filling in descriptions ended with an error; continuing.");
    }
    await t.checkStop();

    // 4. Rate
    try {
      rated = await rateStep(opts, progress, t, owner, since, step);
    } catch (e) {
      if (e instanceof StopRequested) throw e;
      progress(`Rating failed: ${errorText(e)}`);
      stepFailed(t, "rate", e);
    }
    await t.checkStop();

    // 5. What's new
    step(5, "What's new");
    const shortlist = t.node("shortlist");
    shortlist.state("running");
    try {
      summary = await whatsNew(opts, progress, owner, since, t.runId);
      for (const b of summary.best) shortlist.job(b.id);
      shortlist.state("done", undefined, { total: summary.total, perSource: summary.perSource });
    } catch (e) {
      if (e instanceof StopRequested) throw e;
      progress(errorText(e));
      stepFailed(t, "shortlist", e);
      progress("What's new ended with an error.");
    }
    await finish("done");
    return { status: "done", perSource: summary?.perSource ?? {}, best: summary?.best ?? [] };
  } catch (e) {
    if (!(e instanceof StopRequested)) {
      await finish("failed", { error: errorText(e) }).catch(() => {});
      throw e;
    }
    progress(stoppedLine(t.runId ?? 0, e.reason));
    // Still show what was saved before the stop.
    if (!summary && owner) {
      step(5, "What's new");
      summary = await whatsNew(opts, progress, owner, since, t.runId).catch(() => null);
    }
    await finish("stopped", {}, e.reason);
    return { status: "stopped", perSource: summary?.perSource ?? {}, best: summary?.best ?? [] };
  }
}
