import { appendEvents, stopReason } from "./store";
import type { EventKind, HuntEvent, NodeCounts, NodeId, NodeStatus, StopReason } from "./types";

/** Thrown at a checkpoint: `user` pressed Stop, or the run was `taken_over` (closed as dead by a newer run). */
export class StopRequested extends Error {
  constructor(public reason: StopReason = "user") {
    super(reason === "user" ? "Hunt stopped by user" : "Another run took over (no signal for 10 minutes)");
    this.name = "StopRequested";
  }
}

export interface NodeReporter {
  /** `extra` merges into the node's `extra` (e.g. LinkedIn requests made, login searches used). */
  state(s: NodeStatus, note?: string, extra?: Record<string, unknown>): void;
  progress(text: string): void;
  count(key: keyof NodeCounts, n?: number, reason?: string): void;
  sub(name: string, key: string, n?: number): void;
  job(jobId: number): void;
  error(msg: string): void;
}

export interface Reporter {
  runId: number | null;
  node(id: NodeId): NodeReporter;
  checkStop(): Promise<void>;
  flush(): Promise<void>;
}

const noopNode: NodeReporter = { state() {}, progress() {}, count() {}, sub() {}, job() {}, error() {} };

export const noopReporter: Reporter = {
  runId: null,
  node: () => noopNode,
  checkStop: async () => {},
  flush: async () => {},
};

type PendingEvent = Omit<HuntEvent, "id" | "run_id" | "at">;

const FLUSH_MS = 500;
const STOP_CHECK_MS = 1000;
/** How often a stop check also marks the run alive, so a long step with no events is not taken for dead. */
const KEEP_ALIVE_MS = 60_000;

/** Buffers events and writes them in batches. Write failures are logged, never thrown into the hunt. */
export function dbReporter(runId: number): Reporter {
  let buffer: PendingEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> = Promise.resolve();
  let lastStopCheck = 0;
  let stopCheck: Promise<void> = Promise.resolve();
  let lastKeepAlive = 0;

  const flush = (): Promise<void> => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const batch = buffer;
    buffer = [];
    if (batch.length) {
      writing = writing.then(() => appendEvents(runId, batch)).catch((err) => {
        console.warn(`[hunt] could not write ${batch.length} events:`, err instanceof Error ? err.message : err);
      });
    }
    return writing;
  };

  const push = (node: NodeId, kind: EventKind, data: Record<string, unknown>) => {
    buffer.push({ node, kind, data });
    timer ??= setTimeout(() => void flush(), FLUSH_MS);
    timer.unref?.();
  };

  return {
    runId,
    node(id) {
      return {
        state: (status, note, extra) => push(id, "state", { status, ...(note === undefined ? {} : { note }), ...(extra ? { extra } : {}) }),
        progress: (text) => push(id, "progress", { text }),
        count: (key, n = 1, reason) => push(id, "count", reason === undefined ? { key, n } : { key, n, reason }),
        sub: (name, key, n = 1) => push(id, "sub", { name, key, n }),
        job: (jobId) => push(id, "job", { jobId }),
        error: (msg) => push(id, "error", { msg }),
      };
    },
    checkStop() {
      const now = Date.now();
      // The three rating workers ask at the same moment: all of them get the answer of the same check, also when
      // it is "stop". Otherwise two of them would start one more AI call each.
      if (now - lastStopCheck < STOP_CHECK_MS) return stopCheck;
      lastStopCheck = now;
      const touch = now - lastKeepAlive >= KEEP_ALIVE_MS;
      if (touch) lastKeepAlive = now;
      stopCheck = stopReason(runId, touch).then((reason) => {
        if (reason) throw new StopRequested(reason);
      });
      return stopCheck;
    },
    flush,
  };
}
