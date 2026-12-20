import { Cron } from "croner";
import nextEnv from "@next/env";
import { runAsOwner } from "../lib/auth";
import { automationConfigSchema } from "../lib/config";
import { closePdfBrowser } from "../lib/cv/pdf";
import { closeDb } from "../lib/db";
import * as pipeline from "../lib/pipeline";
import * as repo from "../lib/repo";
import { safeJson } from "../lib/settings";
import type { TaskRow, TaskType } from "../lib/types";
import type { MessageKind } from "../lib/llm/prompts";
import { asStep } from "../lib/outreach";
import * as huntTasks from "../lib/hunt/tasks";
import { closeWorkerRuns } from "../lib/hunt/store";

nextEnv.loadEnvConfig(process.cwd());

/**
 * Background worker: executes tasks the dashboard enqueues (scrape, score,
 * tailor, prep, apply…) and runs the scheduled pipeline from Settings.
 * Started alongside the web app by `pnpm dev`.
 */

const MAX_PARALLEL = 2;
/** Task types that must never run twice at the same time. */
const EXCLUSIVE: TaskType[] = ["pipeline", "scrape", "apply", "score", "hunt", "hunt_source", "refilter", "enrich"];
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
      return p.huntRun ? huntTasks.rateTask(task.id, p, progress) : pipeline.scoreJobs(progress, p.jobIds);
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
    case "apply":
      return pipeline.apply(p.jobId, progress);
    case "parse_cv":
      return pipeline.importCv(p, progress);
    case "message":
      return pipeline.message(p.jobId, p.kind as MessageKind, p.context ?? "");
    case "outreach":
      return pipeline.outreach(p.contactId, asStep(p.step), p.context ?? "");
    default:
      throw new Error(`Unknown task type ${task.type}`);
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
        const result = await execute(task);
        await repo.finishTask(task.id, result ?? null);
        log(`✔ #${task.id} ${task.type}`, result ? JSON.stringify(result).slice(0, 200) : "");
      } catch (error) {
        const e = error as Error;
        await repo.failTask(task.id, e.message ?? String(e));
        log(`✖ #${task.id} ${task.type}: ${e.message}`);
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

const schedules = new Map<string, { expression: string; cron: Cron }>();

async function syncSchedules() {
  const rows = await repo.listAutomationSettings();
  const activeOwners = new Set<string>();
  for (const row of rows) {
    const parsed = automationConfigSchema.safeParse(safeJson(row.value));
    if (!parsed.success || !parsed.data.enabled) continue;
    const expression = parsed.data.cron;
    activeOwners.add(row.owner_id);
    if (schedules.get(row.owner_id)?.expression === expression) continue;
    schedules.get(row.owner_id)?.cron.stop();
    try {
      const cron = new Cron(expression, () => {
        log(`Scheduled pipeline run for ${row.owner_id.slice(0, 8)}`);
        void runAsOwner(row.owner_id, () => repo.enqueueTask("pipeline", { scheduled: true }))
          .catch((error) => log(`Scheduled enqueue failed: ${(error as Error).message}`));
      });
      schedules.set(row.owner_id, { expression, cron });
      log(`Scheduler on for ${row.owner_id.slice(0, 8)}: "${expression}" — next ${cron.nextRun()?.toLocaleString()}`);
    } catch (error) {
      log(`Invalid cron "${expression}": ${(error as Error).message}`);
    }
  }
  for (const [ownerId, schedule] of schedules) {
    if (!activeOwners.has(ownerId)) {
      schedule.cron.stop();
      schedules.delete(ownerId);
    }
  }
}

// --- Main ------------------------------------------------------------------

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

const shutdown = async () => {
  for (const schedule of schedules.values()) schedule.cron.stop();
  await closePdfBrowser();
  await closeDb();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
