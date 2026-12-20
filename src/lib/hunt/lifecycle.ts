/**
 * Run lifecycle shared by the hunt runner, the scripts and the worker: take the one-run lock,
 * report through a buffered reporter, and always close the run (and any node left running).
 */
import { dbReporter, StopRequested, type NodeReporter, type Reporter } from "./reporter";
import { acquireRun, finishRun } from "./store";
import type { HuntRun, NodeId, NodeStatus, RunKind, RunOrigin } from "./types";

type Progress = (msg: string) => void;

export const stoppedLine = (runId: number) => `STOPPED ${runId} by user from the Hunt page`;

/** The line a script prints, and the error a worker task fails with, when another run holds the lock. */
export function busyMessage(run: Pick<HuntRun, "id" | "started_at" | "origin">): string {
  const t = new Date(run.started_at);
  const hhmm = `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
  return `Another hunt is running (run #${run.id}, started ${hhmm} from the ${run.origin}). Not starting.`;
}

/** `HUNT_RUN_ID` from the environment: report into that run instead of starting one. */
export function runIdFromEnv(env: Record<string, string | undefined> = process.env): number | null {
  const n = Number(env.HUNT_RUN_ID);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export interface TrackedReporter extends Reporter {
  /** Last state each node was set to in this run. */
  statuses: Map<NodeId, NodeStatus>;
  /** Sets every node still `running` or `queued` to `status`. */
  closeOpen(status: NodeStatus, note?: string): void;
}

/** Wraps a reporter and remembers the last state of every node, so a run can close what it left open. */
export function trackStates(inner: Reporter): TrackedReporter {
  const statuses = new Map<NodeId, NodeStatus>();
  const node = (id: NodeId): NodeReporter => {
    const n = inner.node(id);
    return {
      ...n,
      state(s, note, extra) {
        statuses.set(id, s);
        n.state(s, note, extra);
      },
    };
  };
  return {
    runId: inner.runId,
    statuses,
    node,
    checkStop: () => inner.checkStop(),
    flush: () => inner.flush(),
    closeOpen(status, note) {
      for (const [id, s] of [...statuses]) if (s === "running" || s === "queued") node(id).state(status, note);
    },
  };
}

export interface RunSpec {
  kind: RunKind;
  origin: RunOrigin;
  params?: Record<string, unknown>;
  taskId?: number;
  /** Report into this existing run (`HUNT_RUN_ID`): no lock taken, the run is not finished here. */
  attachTo?: number | null;
  /** The run's steps: on a stop or failure, any step with no state yet is set to `skipped`. */
  steps?: NodeId[];
}

export interface RunOutcome<T> {
  runId: number;
  status: "done" | "stopped";
  result: T | null;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Runs `fn` as one hunt run. Throws `RunBusyError` when another run holds the lock. A stop
 * request ends the run `stopped` (and prints the STOPPED line); any other error ends it
 * `failed` and is rethrown. Must run inside `runAsOwner`.
 */
export async function withRun<T>(spec: RunSpec, fn: (reporter: TrackedReporter) => Promise<T>, progress?: Progress): Promise<RunOutcome<T>> {
  const attached = spec.attachTo != null;
  const runId = attached ? spec.attachTo! : (await acquireRun(spec.kind, spec.origin, spec.params ?? {}, spec.taskId)).id;
  const reporter = trackStates(dbReporter(runId));
  try {
    const result = await fn(reporter);
    await reporter.flush();
    if (!attached) await finishRun(runId, "done", result && typeof result === "object" && !Array.isArray(result) ? (result as Record<string, unknown>) : {});
    return { runId, status: "done", result };
  } catch (e) {
    const stopped = e instanceof StopRequested;
    reporter.closeOpen(stopped ? "stopped" : "failed", stopped ? "stopped by user" : errorText(e).slice(0, 200));
    for (const step of spec.steps ?? []) if (!reporter.statuses.has(step)) reporter.node(step).state("skipped", stopped ? "run stopped" : "run failed");
    await reporter.flush();
    if (!attached) await finishRun(runId, stopped ? "stopped" : "failed", stopped ? {} : { error: errorText(e) });
    if (!stopped) throw e;
    progress?.(stoppedLine(runId));
    return { runId, status: "stopped", result: null };
  }
}
