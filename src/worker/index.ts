import nextEnv from "@next/env";
import { uploadedFile } from "../lib/upload-path";
import { runAsOwner } from "../lib/auth";
import { closePdfBrowser } from "../lib/cv/pdf";
import { closeDb } from "../lib/db";
import * as pipeline from "../lib/pipeline";
import * as repo from "../lib/repo";
import type { TaskRow, TaskType } from "../lib/types";
import type { MessageKind } from "../lib/llm/prompts";
import { asStep } from "../lib/outreach";
import * as huntTasks from "../lib/hunt/tasks";
import { activeRun, closeWorkerRuns } from "../lib/hunt/store";
import { fillLogos } from "../lib/logo-finder";
import { placeOf, waitForPlace } from "./only-one";
import { scheduler } from "./schedules";

nextEnv.loadEnvConfig(process.cwd());

/**
 * Background worker: executes tasks the dashboard enqueues (scrape, score,
 * tailor, prep, apply…) and runs the scheduled pipeline from Settings.
 * Started alongside the web app by `pnpm dev`.
 */

const MAX_PARALLEL = 2;
/** Task types that must never run twice at the same time. */
const EXCLUSIVE: TaskType[] = ["pipeline", "scrape", "score", "hunt", "hunt_source", "refilter", "enrich"];
/** Task types that take the one-hunt-run lock (or rate the same jobs): never claim two at once. */
const HUNT_GROUP: TaskType[] = ["pipeline", "scrape", "score", "hunt", "hunt_source", "refilter", "enrich"];
const running = new Map<number, TaskType>();

const log = (...a: unknown[]) => console.log(new Date().toLocaleTimeString(), ...a);

async function execute(task: TaskRow) {
  const p = JSON.parse(task.payload || "{}");
  const progress = (msg: string) => {
    void repo.setTaskProgress(task.id, msg).catch((error) => log(`#${task.id} progress update failed: ${(error as Error).message}`));
    log(`#${task.id} ${task.type}: ${msg}`);
  };
  switch (task.type) {
    case "pipeline":
      return huntTasks.pipelineTask(task.id, p, progress);
    case "scrape":
      return huntTasks.scrapeTask(task.id, progress);
    case "score":
      return p.huntRun ? huntTasks.rateTask(task.id, p, progress) : pipeline.wholeRating(await pipeline.scoreJobs(progress, p.jobIds));
    case "hunt":
      return huntTasks.huntTask(task.id, p, progress);
    case "hunt_source":
      return huntTasks.sourceTask(task.id, p, progress);
    case "refilter":
      return huntTasks.refilterTask(task.id, p, progress);
    case "enrich":
      return huntTasks.enrichTask(task.id, progress);
    case "signin":
      return huntTasks.signinTask(p, progress);
    case "tailor":
      return pipeline.tailor(p.jobId, progress);
    case "render_cv":
      return { pdf: await pipeline.renderDocument(p.docId) };
    case "prep":
      return pipeline.prep(p.jobId, p.stage, progress);
    case "parse_cv":
      return pipeline.importCv({ rawText: typeof p.rawText === "string" ? p.rawText : undefined, pdfPath: p.pdfPath == null ? undefined : uploadedFile(p.pdfPath, task.owner_id) }, progress);
    case "message":
      return pipeline.message(p.jobId, p.kind as MessageKind, p.context ?? "");
    case "outreach":
      return pipeline.outreach(p.contactId, asStep(p.step), p.context ?? "");
    default:
      throw new Error(`Unknown task type ${task.type}`);
  }
}

/** Work that took minutes must not end as "failed", or stay "running" for ever, because the database was away for a moment. */
async function record(taskId: number, save: () => Promise<void>) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await save();
    } catch (error) {
      if (attempt >= 8) throw error;
      log(`#${taskId} result not saved yet (${(error as Error).message}). Trying again…`);
      await new Promise((r) => setTimeout(r, Math.min(30, 2 ** attempt) * 1000));
    }
  }
}

let ticking = false;

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
  while (running.size < MAX_PARALLEL) {
    const busyExclusive = [...running.values()].filter((t) => EXCLUSIVE.includes(t));
    // pipeline covers scrape+score, and every hunt-run task takes the same lock: block them together
    const exclude = new Set<TaskType>(busyExclusive);
    if (busyExclusive.some((t) => HUNT_GROUP.includes(t))) HUNT_GROUP.forEach((t) => exclude.add(t));
    const task = await repo.claimTask([...exclude]);
    if (!task) return;
    running.set(task.id, task.type);
    log(`▶ #${task.id} ${task.type}`);
    void runAsOwner(task.owner_id, async () => {
      try {
        let result: unknown;
        try {
          result = await execute(task);
        } catch (error) {
          // PostgreSQL refuses a text with a null character, and then the task would stay "running".
          const message = (error instanceof Error ? error.message : String(error)).replaceAll("\0", "");
          log(`✖ #${task.id} ${task.type}: ${message}`);
          return await record(task.id, () => repo.failTask(task.id, message));
        }
        await record(task.id, () => repo.finishTask(task.id, result ?? null));
        log(`✔ #${task.id} ${task.type}`, result ? JSON.stringify(result).slice(0, 200) : "");
      } finally {
        running.delete(task.id);
      }
    }).catch((error) => log(`#${task.id} ${task.type}: could not record the result: ${(error as Error).message}`));
  }
  } finally {
    ticking = false;
  }
}

// --- Scheduler -------------------------------------------------------------

const schedules = scheduler((ownerId) => {
  log(`Scheduled pipeline run for ${ownerId.slice(0, 8)}`);
  void runAsOwner(ownerId, () => repo.enqueueTask("pipeline", { scheduled: true })).catch((error) => log(`Scheduled enqueue failed: ${(error as Error).message}`));
}, log);

const syncSchedules = async () => schedules.sync(await repo.listAutomationSettings());

// --- Main ------------------------------------------------------------------

await waitForPlace(placeOf(process.env.SUPABASE_DATABASE_URL ?? ""), () => log("Another TrackJob worker is running for this database. This one waits, and takes over when that one stops."));

// The database may still be starting (Docker just opened): wait for it instead of crashing,
// otherwise `tsx watch` sits dead until a file changes and every task stays queued.
for (let attempt = 1; ; attempt++) {
  try {
    await repo.requeueStaleTasks();
    // The runs of those tasks would block their own restart for 10 minutes: close them now.
    const closed = await closeWorkerRuns();
    if (closed) log(`Closed ${closed} hunt run(s) left running by the previous worker`);
    await syncSchedules();
    break;
  } catch (error) {
    const wait = Math.min(30, attempt * 5);
    log(`Database not reachable (${(error as Error).message}). Retrying in ${wait}s. Is Docker running?`);
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
}
log("TrackJob Supabase worker ready");
setInterval(() => void tick().catch((error) => log(`Worker tick failed: ${(error as Error).message}`)), 1500);
setInterval(() => void syncSchedules().catch((error) => log(`Scheduler sync failed: ${(error as Error).message}`)), 30_000);

// Jobs come in from many places (hunts, an assistant, by hand), so logos are filled in here for all of
// them. Never during a hunt: both read the same job sites.
let findingLogos = false;
const LOGO_EVERY_MS = 5 * 60_000;
async function findLogos() {
  if (findingLogos || [...running.values()].some((t) => HUNT_GROUP.includes(t))) return;
  findingLogos = true;
  try {
    for (const ownerId of await repo.ownersWithJobs()) {
      await runAsOwner(ownerId, async () => {
        if (await activeRun()) return;
        const r = await fillLogos();
        if (r.borrowed || r.found) log(`Logos: ${r.found} found, ${r.borrowed} taken from another job of the same company, ${r.left} companies left`);
      });
    }
  } finally {
    findingLogos = false;
  }
}
const logosNow = () => void findLogos().catch((error) => log(`Logos: ${(error as Error).message}`));
setTimeout(logosNow, 20_000);
setInterval(logosNow, LOGO_EVERY_MS);

const shutdown = async () => {
  schedules.stop();
  await closePdfBrowser();
  await closeDb();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
