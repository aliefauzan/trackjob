import type { HuntEvent, NodeCounts, NodeId, NodeStatus, NodeView } from "./types";

export interface GraphState {
  lastId: number;
  nodes: Partial<Record<NodeId, NodeView>>;
}

/** A run with no event for this long is treated as crashed. */
const DEAD_AFTER_MS = 10 * 60 * 1000;

/** Statuses that end a node's work for this run. */
const TERMINAL: NodeStatus[] = ["done", "warn", "failed", "skipped", "stopped"];
/** Statuses that also end the node's work but keep its last line (what to do next). */
const HALTED: NodeStatus[] = ["rate_limited", "login_needed"];

const COUNT_KEYS: (keyof NodeCounts)[] = ["seen", "inserted", "known", "duplicates", "filtered", "errors"];

export function isRunDead(lastEventAt: string, now: Date): boolean {
  return now.getTime() - new Date(lastEventAt).getTime() > DEAD_AFTER_MS;
}

export function emptyNode(): NodeView {
  return {
    status: "idle",
    now: null,
    counts: { seen: 0, inserted: 0, known: 0, duplicates: 0, filtered: 0, errors: 0 },
    reasons: {},
    subs: {},
    jobs: [],
    lastError: null,
    startedAt: null,
    endedAt: null,
    extra: {},
  };
}

function setStatus(node: NodeView, status: NodeStatus, at: string) {
  node.status = status;
  if (status === "running") {
    node.startedAt ??= at;
    node.endedAt = null;
  } else if (TERMINAL.includes(status)) {
    node.endedAt = at;
    node.now = null;
  } else if (HALTED.includes(status)) {
    node.endedAt = at;
  }
}

function apply(node: NodeView, e: HuntEvent) {
  const d = e.data;
  switch (e.kind) {
    case "state": {
      setStatus(node, d.status as NodeStatus, e.at);
      if (typeof d.note === "string") node.now = d.note;
      if (d.extra && typeof d.extra === "object") Object.assign(node.extra, d.extra);
      break;
    }
    case "progress":
      node.now = String(d.text ?? "");
      break;
    case "count": {
      const key = d.key as keyof NodeCounts;
      if (!COUNT_KEYS.includes(key)) break;
      const n = typeof d.n === "number" ? d.n : 1;
      node.counts[key] += n;
      if (typeof d.reason === "string" && d.reason) node.reasons[d.reason] = (node.reasons[d.reason] ?? 0) + n;
      break;
    }
    case "job":
      if (typeof d.jobId === "number") node.jobs.push(d.jobId);
      break;
    case "error":
      node.lastError = String(d.msg ?? "");
      node.counts.errors += 1;
      break;
    case "login_needed":
      setStatus(node, "login_needed", e.at);
      break;
    case "rate_limited":
      setStatus(node, "rate_limited", e.at);
      break;
    case "sub": {
      const name = String(d.name ?? "");
      const key = String(d.key ?? "");
      if (!name || !key) break;
      const sub = (node.subs[name] ??= {});
      sub[key] = (sub[key] ?? 0) + (typeof d.n === "number" ? d.n : 1);
      break;
    }
  }
}

/** Folds events (oldest first) into per-node views. Pass `prev` to continue from an earlier page; `prev` is not mutated. */
export function foldEvents(events: HuntEvent[], prev?: { lastId: number; nodes: Partial<Record<NodeId, NodeView>> }): GraphState {
  const state: GraphState = prev ? structuredClone(prev) : { lastId: 0, nodes: {} };
  for (const e of events) {
    const node = (state.nodes[e.node] ??= emptyNode());
    apply(node, e);
    state.lastId = Math.max(state.lastId, e.id);
  }
  return state;
}
