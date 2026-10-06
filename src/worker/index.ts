import { Cron } from "croner";
import { closePdfBrowser } from "../lib/cv/pdf";
import * as pipeline from "../lib/pipeline";
import * as repo from "../lib/repo";
import { getConfig } from "../lib/settings";
import type { TaskRow, TaskType } from "../lib/types";
import type { MessageKind } from "../lib/llm/prompts";

/**
 * Background worker: executes tasks the dashboard enqueues (scrape, score,
 * tailor, prep, apply…) and runs the scheduled pipeline from Settings.
 * Started alongside the web app by `pnpm dev`.
 */

const MAX_PARALLEL = 2;
/** Task types that must never run twice at the same time. */
const EXCLUSIVE: TaskType[] = ["pipeline", "scrape", "apply", "score"];
const running = new Map<number, TaskType>();

const log = (...a: unknown[]) => console.log(new Date().toLocaleTimeString(), ...a);

async function execute(task: TaskRow) {
  const p = JSON.parse(task.payload || "{}");
  const progress = (msg: string) => {
    repo.setTaskProgress(task.id, msg);
    log(`#${task.id} ${task.type}: ${msg}`);
  };
  switch (task.type) {
    case "pipeline":
      return pipeline.runPipeline(progress);
    case "scrape":
      return pipeline.scrape(progress);
    case "score":
      return pipeline.scoreJobs(progress, p.jobIds);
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
    default:
      throw new Error(`Unknown task type ${task.type}`);
  }
}

function tick() {
  while (running.size < MAX_PARALLEL) {
    const busyExclusive = [...running.values()].filter((t) => EXCLUSIVE.includes(t));
    // pipeline covers scrape+score, so block those together
    const exclude = new Set<TaskType>(busyExclusive);
    if (busyExclusive.some((t) => ["pipeline", "scrape", "score"].includes(t))) {
      ["pipeline", "scrape", "score"].forEach((t) => exclude.add(t as TaskType));
    }
    const task = repo.claimTask([...exclude]);
    if (!task) return;
    running.set(task.id, task.type);
    log(`▶ #${task.id} ${task.type}`);
    execute(task)
      .then((result) => {
        repo.finishTask(task.id, result ?? null);
        log(`✔ #${task.id} ${task.type}`, result ? JSON.stringify(result).slice(0, 200) : "");
      })
      .catch((e: Error) => {
        repo.failTask(task.id, e.message ?? String(e));
        log(`✖ #${task.id} ${task.type}: ${e.message}`);
      })
      .finally(() => running.delete(task.id));
  }
}

// --- Scheduler -------------------------------------------------------------

let cron: Cron | null = null;
let cronKey = "";

function syncSchedule() {
  const auto = getConfig("automation");
  const key = auto.enabled ? auto.cron : "";
  if (key === cronKey) return;
  cron?.stop();
  cron = null;
  cronKey = key;
  if (!key) {
    log("Scheduler off (enable it in Settings → Automation)");
    return;
  }
  try {
    cron = new Cron(key, () => {
      log("⏰ Scheduled pipeline run");
      repo.enqueueTask("pipeline", { scheduled: true });
    });
    log(`Scheduler on: "${key}" — next run ${cron.nextRun()?.toLocaleString()}`);
  } catch (e) {
    log(`Invalid cron "${key}": ${(e as Error).message}`);
  }
}

// --- Main ------------------------------------------------------------------

repo.requeueStaleTasks();
syncSchedule();
log("TrackJob worker ready");
setInterval(tick, 1500);
setInterval(syncSchedule, 30_000);

const shutdown = async () => {
  cron?.stop();
  await closePdfBrowser();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
