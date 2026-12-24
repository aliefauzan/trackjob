/**
 * Run lifecycle shared by the hunt runner, the scripts and the worker: take the one-run lock,
 * report through a buffered reporter, and always close the run (and any node left running).
 */
import { currentOwnerId, runAsOwner } from "../auth";
import { dbReporter, StopRequested, type NodeReporter, type Reporter } from "./reporter";
import { acquireRun, finishRun, requestStop } from "./store";
import type { HuntRun, NodeId, NodeStatus, RunKind, RunOrigin, StopReason } from "./types";

type Progress = (msg: string) => void;

/** The line a stopped run prints: Stop pressed by the user, or the run closed as dead by a newer one. */
export const stoppedLine = (runId: number, reason: StopReason = "user") =>
  reason === "user" ? `STOPPED ${runId} by user from the Hunt page` : `STOPPED ${runId}: another run took over (no signal for 10 minutes)`;

/** Note on the nodes a stop leaves open. */
export const stoppedNote = (reason: StopReason = "user") => (reason === "user" ? "stopped by user" : "another run took over");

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
 * request ends the run `stopped` (and prints the STOPPED line); a run taken over by a newer one
 * keeps the `failed` status it was closed with; any other error ends it `failed` and is
 * rethrown. Must run inside `runAsOwner`.
 */
export async function withRun<T>(spec: RunSpec, fn: (reporter: TrackedReporter) => Promise<T>, progress?: Progress): Promise<RunOutcome<T>> {
  const attached = spec.attachTo != null;
  const runId = attached ? spec.attachTo! : (await acquireRun(spec.kind, spec.origin, spec.params ?? {}, spec.taskId)).id;
  const reporter = trackStates(dbReporter(runId));
  const unwatch = !attached && spec.origin === "terminal" ? await watchQuit(runId, reporter, progress) : undefined;
  try {
    const result = await fn(reporter);
    await reporter.flush();
    if (!attached) await finishRun(runId, "done", result && typeof result === "object" && !Array.isArray(result) ? (result as Record<string, unknown>) : {});
    return { runId, status: "done", result };
  } catch (e) {
    const stopped = e instanceof StopRequested;
    const reason = stopped ? e.reason : undefined;
    reporter.closeOpen(stopped ? "stopped" : "failed", stopped ? stoppedNote(reason) : errorText(e).slice(0, 200));
    for (const step of spec.steps ?? []) if (!reporter.statuses.has(step)) reporter.node(step).state("skipped", stopped ? "run stopped" : "run failed");
    await reporter.flush();
    // A taken-over run was already closed `failed` by the run that took over: leave it so.
    if (!attached && reason !== "taken_over") await finishRun(runId, stopped ? "stopped" : "failed", stopped ? {} : { error: errorText(e) });
    if (!stopped) throw e;
    progress?.(stoppedLine(runId, reason));
    return { runId, status: "stopped", result: null };
  } finally {
    unwatch?.();
  }
}

export interface StopSignalDeps {
  /** Asks the run to stop at its next checkpoint (Stop on the Hunt page does the same). */
  requestStop: () => Promise<void>;
  /** Writes the events still buffered. */
  flush?: () => Promise<void>;
  /** Closes the run as `stopped` (inside `runAsOwner`). */
  finishStopped: () => Promise<void>;
  log: (line: string) => void;
  exit: (code: number) => void;
  /** Longest wait for flush + finish before exiting anyway. Default 2 s. */
  timeoutMs?: number;
}

/**
 * Signal handling for a terminal run. The first Ctrl-C asks for a stop at the next checkpoint. A
 * second Ctrl-C, SIGTERM, or SIGHUP (the terminal window was closed) closes the run as `stopped`
 * (waiting 2 s at most) and exits with 130, 143 or 129, so the run does not stay open until it
 * counts as dead.
 */
export function stopSignalHandler(deps: StopSignalDeps): (signal: QuitSignal) => Promise<void> {
  let interrupted = false;
  let quitting = false;
  const quit = async (code: number) => {
    if (quitting) return;
    quitting = true;
    const close = (async () => {
      await deps.flush?.().catch(() => {});
      await deps.finishStopped();
    })().catch(() => {});
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, deps.timeoutMs ?? 2000);
    });
    await Promise.race([close, timeout]);
    clearTimeout(timer);
    deps.exit(code);
  };
  return async (signal) => {
    if (signal === "SIGINT" && !interrupted) {
      interrupted = true;
      deps.log("\nStopping after the current step… (Ctrl-C again to quit now)");
      await deps.requestStop().catch(() => quit(130));
      return;
    }
    await quit(QUIT_CODES[signal]);
  };
}

const QUIT_CODES = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const;
export type QuitSignal = keyof typeof QUIT_CODES;

/**
 * Closes the run of this terminal when the user quits it. Without this, every later hunt is refused
 * for 10 minutes ("Another hunt is running"). Returns how to stop watching. Call inside `runAsOwner`.
 */
export async function watchQuit(runId: number, reporter: Pick<Reporter, "flush">, log: Progress = () => {}): Promise<() => void> {
  const ownerId = await currentOwnerId();
  const onSignal = stopSignalHandler({
    requestStop: () => runAsOwner(ownerId, () => requestStop(runId)),
    flush: () => reporter.flush(),
    finishStopped: () => runAsOwner(ownerId, () => finishRun(runId, "stopped", { note: "quit from the terminal" })),
    log,
    exit: (code) => process.exit(code),
  });
  const listeners = (Object.keys(QUIT_CODES) as QuitSignal[]).map((signal) => [signal, () => void onSignal(signal)] as const);
  for (const [signal, listener] of listeners) process.on(signal, listener);
  // A closed window cannot be written to: that error must not end the process before the run is closed.
  const ignore = () => {};
  process.stdout.on("error", ignore);
  process.stderr.on("error", ignore);
  return () => {
    for (const [signal, listener] of listeners) process.off(signal, listener);
  };
}
