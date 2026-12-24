/**
 * Worker tasks that report to the hunt graph. Each takes the one-run lock with its task id
 * (`acquireRun`), except `signin`, which only reports onto the latest run. Call inside `runAsOwner`.
 */
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { refilterJobs } from "../refilter";
import { requireThisComputer } from "../this-computer";
import { runPipeline, scoreJobs, scrape, scrapeAll, wholeRating } from "../pipeline";
import { busyMessage, withRun, type RunSpec } from "./lifecycle";
import { pickHuntOptions, withinSchema } from "./options";
import { dbReporter, noopReporter } from "./reporter";
import { DEFAULT_HUNT_OPTIONS, runEnrich, runHunt, type HuntOptions } from "./run";
import { resolveScrapeOverrides } from "./scrape-args";
import { acquireRun, listRuns, RunBusyError } from "./store";
import type { NodeId, NodeStatus } from "./types";

type Progress = (msg: string) => void;

export type SigninSite = "threads" | "linkedin";

/** Source nodes a Run button may scrape on their own, and the `pnpm scrape --only` name for each. */
const SOURCE_ONLY: Partial<Record<NodeId, string>> = {
  remote: "remote",
  kalibrr: "kalibrr",
  jobstreet: "jobstreet",
  glints: "glints",
  web: "web",
  threads: "threads",
  ats: "ats",
  boards: "boards",
  gigs: "gigs",
};

/** Scrape flags for one source. LinkedIn (login), Threads (login) and Firecrawl have no Run button. */
export function sourceScrapeArgs(node: NodeId, within: string | undefined): string[] {
  const base = ["--within", within || "week"];
  if (node === "linkedin_guest") return [...base, "--linkedin"];
  const only = SOURCE_ONLY[node];
  if (!only) throw new Error(`${node} has no Run button`);
  return [...base, "--only", only];
}

/** What a `pnpm signin` output line means for the site's login node, if anything. */
export function signinLineState(site: SigninSite, line: string): { node: NodeId; status: NodeStatus; note: string } | null {
  const node: NodeId = site === "threads" ? "threads_login" : "linkedin_login";
  if (line.startsWith("LOGIN_OK")) return { node, status: "done", note: line.trim() };
  if (line.startsWith("LOGIN_NEEDED")) return { node, status: "login_needed", note: line.trim() };
  return null;
}

/** Turns the lock error into the same line the scripts print. */
async function locked<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof RunBusyError) throw new Error(busyMessage(e.run));
    throw e;
  }
}

/** `hunt` `{ options }`: the whole hunt, as `pnpm hunt` runs it. */
export async function huntTask(taskId: number, payload: { options?: Partial<HuntOptions> }, progress: Progress) {
  // Rebuilt from known keys: scrapeExtra (CLI-only flags) never comes from a task payload.
  const options: HuntOptions = { ...DEFAULT_HUNT_OPTIONS, ...pickHuntOptions(payload.options), scrapeExtra: [] };
  const run = await locked(() => acquireRun("hunt", "button", { options }, taskId));
  // The hunt's lines are terminal lines (some start with a blank line).
  const lines = (m: string) => {
    const line = m.trim();
    if (line) progress(line);
  };
  return runHunt(options, lines, dbReporter(run.id), { origin: "button" });
}

/** `hunt_source` `{ node, within }`: scrape one source, insert and filter as usual. */
export async function sourceTask(taskId: number, payload: { node: NodeId; within?: string }, progress: Progress) {
  const within = withinSchema.safeParse(payload.within).success ? payload.within : undefined;
  const args = sourceScrapeArgs(payload.node, within);
  return locked(() =>
    withRun({ kind: "source", origin: "button", params: { node: payload.node, within: within ?? "week" }, taskId }, async (r) => scrape(progress, await resolveScrapeOverrides(args), r), progress),
  );
}

/**
 * `refilter` `{ runId?, sinceHours?, days? }`: re-check jobs still waiting for review. Default: the
 * jobs of the latest scraping run (hunt, scrape, source or pipeline), else the last 24 hours.
 */
export async function refilterTask(taskId: number, payload: { runId?: number; sinceHours?: number; days?: number }, progress: Progress) {
  let runId = payload.runId ?? null;
  if (runId == null && !payload.sinceHours) {
    runId = (await listRuns(20)).find((r) => ["hunt", "scrape", "source", "pipeline"].includes(r.kind))?.id ?? null;
  }
  const sinceHours = payload.sinceHours ?? (runId == null ? 24 : 0);
  const opts = { days: payload.days ?? 30, sinceHours, dry: false, open: true, checkLinkedin: true, runId };
  return locked(() => withRun({ kind: "refilter", origin: "button", params: opts, taskId }, (r) => refilterJobs(opts, progress, r), progress));
}

/** `enrich` `{}`: LinkedIn descriptions, then JobStreet/Glints full ads (100 newest). */
export async function enrichTask(taskId: number, progress: Progress) {
  return locked(() => withRun({ kind: "enrich", origin: "button", taskId }, (r) => runEnrich(progress, r), progress));
}

/** `score` `{ jobIds?, huntRun: true }`: rate as a run on the graph. */
export async function rateTask(taskId: number, payload: { jobIds?: number[] }, progress: Progress) {
  const out = await locked(() => withRun({ kind: "rate", origin: "button", params: { jobIds: payload.jobIds ?? null }, taskId }, (r) => scoreJobs(progress, payload.jobIds, r), progress));
  if (out.result) wholeRating(out.result);
  return out;
}

/** `scrape` (Search now): every enabled source with the saved settings. Returns the scrape stats as before. */
export async function scrapeTask(taskId: number, progress: Progress) {
  const out = await locked(() => withRun({ kind: "scrape", origin: "button", taskId }, (r) => scrapeAll(progress, r), progress));
  return out.result ?? { stopped: true, runId: out.runId };
}

/** The scheduled pipeline's steps after the sources, as drawn on the graph. */
export const PIPELINE_STEPS: NodeId[] = ["expire", "refilter", "enrich", "rate", "shortlist", "tailor_notify"];

/** `pipeline`: origin `schedule` when the cron enqueued it (`{ scheduled: true }`), else `button`. */
export async function pipelineTask(taskId: number, payload: { scheduled?: boolean }, progress: Progress) {
  const spec: RunSpec = { kind: "pipeline", origin: payload.scheduled ? "schedule" : "button", params: payload, taskId, steps: PIPELINE_STEPS };
  const out = await locked(() => withRun(spec, (r) => runPipeline(progress, r), progress));
  return out.result ?? { stopped: true, runId: out.runId };
}

/**
 * `signin` `{ site }`: opens the sign-in window (`pnpm -s signin <site>`); the user signs in there.
 * Streams its lines to the site's login node on the latest run, if there is one. Never types credentials.
 */
export async function signinTask(payload: { site: SigninSite }, progress: Progress) {
  const site = payload.site;
  if (site !== "threads" && site !== "linkedin") throw new Error(`signin takes threads or linkedin, not ${String(site)}`);
  // The window opens on this computer, in the browser profile of its owner.
  await requireThisComputer();
  const [latest] = await listRuns(1);
  const reporter = latest ? dbReporter(latest.id) : noopReporter;
  const nodeId: NodeId = site === "threads" ? "threads_login" : "linkedin_login";
  const node = reporter.node(nodeId);
  node.state("running", "Waiting for you to sign in in the window that opened");
  const child = spawn("pnpm", ["-s", "signin", site], { cwd: process.cwd(), env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  let result = null as NodeStatus | null;
  let lastErr = "";
  const onLine = (line: string) => {
    if (!line.trim()) return;
    progress(line);
    node.progress(line);
    const st = signinLineState(site, line);
    if (st) {
      result = st.status;
      node.state(st.status, st.note);
    }
  };
  createInterface({ input: child.stdout }).on("line", onLine);
  createInterface({ input: child.stderr }).on("line", (line) => {
    if (line.trim()) lastErr = line.trim();
    onLine(line);
  });
  const code = await new Promise<number | null>((resolve) => {
    child.on("close", resolve);
    child.on("error", (e) => {
      lastErr = e.message;
      resolve(-1);
    });
  });
  if (code !== 0 && result !== "login_needed") {
    const msg = lastErr || `pnpm signin ${site} exited with code ${code}`;
    node.error(msg.slice(0, 200));
    node.state("failed", msg.slice(0, 200));
    result = "failed";
  } else if (!result) {
    node.state("failed", "Sign-in ended without LOGIN_OK");
    result = "failed";
  }
  await reporter.flush();
  if (result !== "done") throw new Error(result === "login_needed" ? `Still not signed in to ${site}` : lastErr || `Sign-in to ${site} failed`);
  return { site, ok: true };
}
