import { appendEvents, isStopRequested } from "./store";
import type { EventKind, HuntEvent, NodeCounts, NodeId, NodeStatus } from "./types";

export class StopRequested extends Error {
  constructor() {
    super("Hunt stopped by user");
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

/** Buffers events and writes them in batches. Write failures are logged, never thrown into the hunt. */
export function dbReporter(runId: number): Reporter {
  let buffer: PendingEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: Promise<void> = Promise.resolve();
  let lastStopCheck = 0;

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
    async checkStop() {
      const now = Date.now();
      if (now - lastStopCheck < STOP_CHECK_MS) return;
      lastStopCheck = now;
      if (await isStopRequested(runId)) throw new StopRequested();
    },
    flush,
  };
}
