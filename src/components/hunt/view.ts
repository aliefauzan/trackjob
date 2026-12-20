/**
 * Pure view helpers for the hunt graph: what status a node shows, its main number, where it sits,
 * what its wire says, and the derived numbers for Rate and Shortlist. No React, no fetch.
 */
import type { NodeDef } from "@/lib/hunt/catalog";
import type { GraphState } from "@/lib/hunt/state";
import type { HuntRun, NodeId, NodeStatus, NodeView, RunKind } from "@/lib/hunt/types";
import { taskProgress } from "@/lib/task-progress";

/**
 * What a node card shows: a node status, `loading` until the run's first events page is in,
 * `not_reached` for a node a finished run never touched, or `no_signal` for a node left running
 * by a run that ended or went dead.
 */
export type ShownStatus = NodeStatus | "not_reached" | "loading" | "no_signal";

/** A job as the hunt graph lists it (`GET /api/hunt/runs/[id]/jobs`). */
export interface RunJob {
  id: number;
  title: string;
  company: string;
  location: string;
  score: number | null;
  stage: string;
  source_node: string | null;
}

export const SOURCE_IDS: NodeId[] = [
  "linkedin_guest", "linkedin_login", "remote", "kalibrr", "jobstreet", "glints", "firecrawl", "web",
  "threads", "threads_login", "ats", "boards", "gigs",
];

export const isSource = (id: NodeId) => SOURCE_IDS.includes(id);

export const STATUS_LABEL: Record<ShownStatus, string> = {
  off: "off",
  idle: "idle",
  queued: "queued",
  running: "running",
  done: "done",
  warn: "done with warnings",
  failed: "failed",
  rate_limited: "rate limited",
  login_needed: "login needed",
  skipped: "skipped",
  stopped: "stopped",
  not_reached: "not reached",
  loading: "loading…",
  no_signal: "no signal",
};

/** Tailwind class for the status stripe and the chip dot. */
export const STATUS_TONE: Record<ShownStatus, string> = {
  done: "bg-success",
  running: "bg-primary animate-pulse",
  warn: "bg-warning",
  failed: "bg-destructive",
  rate_limited: "bg-destructive",
  login_needed: "bg-warning",
  queued: "bg-info",
  skipped: "bg-fill",
  stopped: "bg-fill",
  off: "bg-fill",
  idle: "bg-fill",
  not_reached: "bg-fill",
  loading: "bg-fill animate-pulse",
  no_signal: "bg-fill",
};

/**
 * The status a node shows. A node with events shows its own status, except a node still `running`
 * or `queued` in a run that ended or is dead (`dead`): that shows `no_signal`, unless a login window
 * opened from this page still reports onto the run (`watching`). A node with no events: `off` when
 * Settings has it off, `loading` until the selected run's first events page is in (`loaded`
 * false), `idle` while there is no run or the run is still going, `not_reached` once the run ended.
 */
export function shownStatus(
  def: Pick<NodeDef, "on">, view: NodeView | undefined, run: Pick<HuntRun, "status"> | null, loaded = true, dead = false, watching = false,
): ShownStatus {
  if (view) {
    const open = view.status === "running" || view.status === "queued";
    if (open && run && !watching && (run.status !== "running" || dead)) return "no_signal";
    return view.status;
  }
  if (!def.on) return "off";
  if (!loaded) return "loading";
  if (!run || run.status === "running") return "idle";
  return "not_reached";
}

/** The one number a collapsed node shows, with its unit. */
export function mainMetric(id: NodeId, view: NodeView | undefined): { value: string; label: string } | null {
  if (!view) return null;
  const n = (v: unknown) => (typeof v === "number" ? v : null);
  if (isSource(id)) return { value: String(view.counts.inserted), label: "new" };
  switch (id) {
    case "start":
      return typeof view.extra.within === "string" ? { value: view.extra.within, label: "posted within" } : null;
    case "refilter":
      return { value: String(view.counts.filtered), label: `removed of ${view.counts.seen}` };
    case "enrich":
      return { value: String(Object.values(view.subs).reduce((a, s) => a + (s.updated ?? 0), 0)), label: "filled" };
    case "rate": {
      const p = rateProgress(view);
      return p.total ? { value: `${p.done}/${p.total}`, label: "rated" } : { value: String(view.jobs.length), label: "rated" };
    }
    case "shortlist": {
      const total = n(view.extra.total) ?? n(view.extra.shortlisted) ?? view.jobs.length;
      return { value: String(total), label: n(view.extra.shortlisted) != null ? "shortlisted" : "new jobs" };
    }
    case "expire":
      return { value: String(n(view.extra.expired) ?? view.counts.filtered), label: "expired" };
    case "tailor_notify":
      return { value: String(n(view.extra.tailored) ?? view.jobs.length), label: "tailored" };
    default:
      return null;
  }
}

/** The count a wire carries out of `id` ("34 new"), or null when there is nothing to say yet. */
export function wireLabel(id: NodeId, view: NodeView | undefined): string | null {
  if (!view || id === "start" || view.status === "skipped") return null;
  const m = mainMetric(id, view);
  if (!m) return null;
  if (id === "rate") return `${view.jobs.length} rated`;
  return `${m.value} ${m.label.split(" ")[0]}`;
}

/** Card sizes the layout assumes (collapsed). */
export const NODE_W = 248;
export const NODE_H = 108;
const OFF_H = 48;
const GAP_Y = 14;
const COL_GAP = 72;
const SUB_GAP = 24;

/** Lowest zoom the canvas opens at: card labels and status chips stay about 11 px or larger on screen. */
export const READABLE_ZOOM = 0.92;

/**
 * Default positions: one column per stage, left to right. Sources run down two sub-columns in
 * pipeline order (the first half, then the rest), so the column is half as tall and readable
 * without zooming out. The other columns are centred on the tallest one; extra nodes in a
 * column (expire, tailor_notify) stack under it.
 */
export function layoutPositions(defs: NodeDef[]): Record<string, { x: number; y: number }> {
  const height = (d: NodeDef) => (d.on ? NODE_H : OFF_H);
  // Lane 0 = start, lanes 1–2 = sources, lane c+1 = column c after that.
  const lanes = new Map<number, NodeDef[]>();
  const add = (lane: number, d: NodeDef) => lanes.set(lane, [...(lanes.get(lane) ?? []), d]);
  const sources = defs.filter((d) => d.column === 1);
  const half = Math.ceil(sources.length / 2);
  for (const d of defs) {
    if (d.column === 0) add(0, d);
    else if (d.column === 1) add(sources.indexOf(d) < half ? 1 : 2, d);
    else add(d.column + 1, d);
  }
  const laneX = (lane: number) => {
    if (lane === 0) return 0;
    const first = NODE_W + COL_GAP;
    if (lane === 1) return first;
    if (lane === 2) return first + NODE_W + SUB_GAP;
    return first + 2 * NODE_W + SUB_GAP + COL_GAP + (lane - 3) * (NODE_W + COL_GAP);
  };
  const laneHeight = (ds: NodeDef[]) => ds.reduce((a, d) => a + height(d), 0) + GAP_Y * Math.max(0, ds.length - 1);
  const tallest = Math.max(0, ...[...lanes.values()].map(laneHeight));
  const out: Record<string, { x: number; y: number }> = {};
  for (const [lane, ds] of lanes) {
    // Source sub-columns start at the top; single nodes sit in the middle.
    let y = lane === 1 || lane === 2 ? 0 : Math.round((tallest - laneHeight(ds)) / 2);
    for (const d of ds) {
      out[d.id] = { x: laneX(lane), y };
      y += height(d) + GAP_Y;
    }
  }
  return out;
}

/**
 * The viewport the canvas opens at: fit everything when that keeps the zoom at `minZoom` or more
 * (capped at 1); otherwise `minZoom`, anchored at the top left so the start and the sources show
 * first and the user pans to the rest. Axes that fit are centred.
 */
export function initialViewport(
  positions: Record<string, { x: number; y: number }>,
  size: { width: number; height: number },
  minZoom = READABLE_ZOOM,
  pad = 16,
): { x: number; y: number; zoom: number } {
  const pts = Object.values(positions);
  if (!pts.length || size.width <= 0 || size.height <= 0) return { x: pad, y: pad, zoom: minZoom };
  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const w = Math.max(...pts.map((p) => p.x)) + NODE_W - minX;
  const h = Math.max(...pts.map((p) => p.y)) + NODE_H - minY;
  const fit = Math.min((size.width - 2 * pad) / w, (size.height - 2 * pad) / h);
  const zoom = Math.min(1, Math.max(minZoom, fit));
  const axis = (avail: number, len: number, min: number) => (len * zoom <= avail - 2 * pad ? (avail - len * zoom) / 2 - min * zoom : pad - min * zoom);
  return { x: axis(size.width, w, minX), y: axis(size.height, h, minY), zoom };
}

/** Wires: start (or expire) to every source that is on, sources to re-check, then down the chain. */
export function graphEdges(defs: NodeDef[]): { id: string; source: NodeId; target: NodeId }[] {
  const has = new Set(defs.map((d) => d.id));
  const edge = (source: NodeId, target: NodeId) => ({ id: `${source}->${target}`, source, target });
  const out: ReturnType<typeof edge>[] = [];
  if (has.has("expire") && has.has("start")) out.push(edge("expire", "start"));
  for (const d of defs) {
    if (!isSource(d.id) || !d.on) continue;
    if (has.has("start")) out.push(edge("start", d.id));
    if (has.has("refilter")) out.push(edge(d.id, "refilter"));
  }
  const chain: NodeId[] = ["refilter", "enrich", "rate", "shortlist", "tailor_notify"];
  const present = chain.filter((id) => has.has(id));
  for (let i = 1; i < present.length; i++) out.push(edge(present[i - 1], present[i]));
  return out;
}

/**
 * The node to outline as "next": while the run is going and no node is running, the first node
 * that is on and has no events yet, after the last node that has some. Null otherwise.
 */
export function nextNode(defs: NodeDef[], graph: GraphState, run: Pick<HuntRun, "status"> | null): NodeId | null {
  if (!run || run.status !== "running") return null;
  const ordered = [...defs].sort((a, b) => a.column - b.column);
  if (ordered.some((d) => graph.nodes[d.id]?.status === "running")) return null;
  let last = -1;
  ordered.forEach((d, i) => {
    if (graph.nodes[d.id]) last = i;
  });
  return ordered.slice(last + 1).find((d) => d.on)?.id ?? null;
}

/** Rate node progress: n of total, percent, ETA (from the "Scored n/m" line), failed. */
export function rateProgress(view: NodeView, now = Date.now()) {
  const total = view.counts.seen;
  const failed = view.counts.errors;
  const ended = view.endedAt != null;
  const p = view.now ? taskProgress(view.now, view.startedAt, now) : null;
  const done = ended ? total : p?.done ?? Math.min(total, view.jobs.length + failed);
  const percent = total ? Math.round((done / total) * 100) : null;
  const etaMs = ended ? null : p?.etaMs ?? null;
  return { done, total, percent, etaMs, failed };
}

/** Scores in ten buckets: 0–9, 10–19, … 90–100. */
export function scoreHistogram(scores: (number | null | undefined)[]): number[] {
  const out = Array<number>(10).fill(0);
  for (const s of scores) {
    if (typeof s !== "number" || Number.isNaN(s)) continue;
    out[Math.min(9, Math.max(0, Math.floor(s / 10)))] += 1;
  }
  return out;
}

/** The `n` most common filter reasons, most first. */
export function topReasons(reasons: Record<string, number>, n = 3): [string, number][] {
  return Object.entries(reasons).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n);
}

const SUB_KEY_ORDER = ["fetched", "matched", "seen", "attempted", "inserted", "updated", "known", "duplicates", "skipped", "filtered", "closed", "missing", "failed", "errors", "shortlisted"];

/**
 * Sub rows as a table. Remote boards use fetched/matched/inserted/skipped; career and job boards
 * use the node count keys; enrich uses attempted/updated/closed/failed. Columns are the keys any row has.
 */
export function subTable(subs: NodeView["subs"]): { columns: string[]; rows: { name: string; values: Record<string, number> }[] } {
  const keys = new Set<string>();
  for (const s of Object.values(subs)) for (const k of Object.keys(s)) keys.add(k);
  const rank = (k: string) => (SUB_KEY_ORDER.includes(k) ? SUB_KEY_ORDER.indexOf(k) : SUB_KEY_ORDER.length);
  const columns = [...keys].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const rows = Object.entries(subs)
    .map(([name, values]) => ({ name, values: values as Record<string, number> }))
    .sort((a, b) => (b.values.inserted ?? 0) - (a.values.inserted ?? 0) || a.name.localeCompare(b.name));
  return { columns, rows };
}

/** The finished run of the same kind just before `run` in the list (newest first), if any. */
export function previousRun(runs: HuntRun[], run: Pick<HuntRun, "id" | "kind"> | null): HuntRun | null {
  if (!run) return null;
  return runs.filter((r) => r.kind === run.kind && r.id < run.id && r.status !== "running").sort((a, b) => b.id - a.id)[0] ?? null;
}

/** "+5", "−3", "±0" for a source's new jobs against the previous run; null without a previous view. */
export function insertedDelta(cur: NodeView | undefined, prev: NodeView | undefined): string | null {
  if (!cur || !prev) return null;
  const d = cur.counts.inserted - prev.counts.inserted;
  return d > 0 ? `+${d}` : d < 0 ? `−${-d}` : "±0";
}

/** Sum of `inserted` over the source nodes: the run's total new jobs, as the wires show it. */
export function totalNew(graph: GraphState): number {
  return SOURCE_IDS.reduce((a, id) => a + (graph.nodes[id]?.counts.inserted ?? 0), 0);
}

const hhmm = (iso: string) => {
  const t = new Date(iso);
  return `${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
};

export { hhmm };

/** Why Run buttons are disabled while a run holds the lock (same words as the API's 409). */
export function busyReason(run: Pick<HuntRun, "id" | "started_at" | "origin"> | null): string | null {
  if (!run) return null;
  return `Another hunt is running (run #${run.id}, started ${hhmm(run.started_at)} from the ${run.origin}).`;
}

/** The login site a node's "Open login window" button opens. */
export function loginSite(id: NodeId): "threads" | "linkedin" | null {
  if (id === "linkedin_login" || id === "linkedin_guest") return "linkedin";
  if (id === "threads_login" || id === "threads") return "threads";
  return null;
}

/** True once `pnpm signin` reported `LOGIN_OK` on this node. */
export const loginOk = (view: NodeView | undefined) => !!view && view.status === "done" && /^LOGIN_OK/.test(view.now ?? "");

/** The login node a source falls back to: `LOGIN_OK` from `pnpm signin` lands there, not on the source. */
const LOGIN_NODE: Partial<Record<NodeId, NodeId>> = { threads: "threads_login", linkedin_guest: "linkedin_login" };

/** True when this node, or the login node it falls back to, got `LOGIN_OK` in this run. */
export function signedIn(id: NodeId, graph: GraphState): boolean {
  const login = LOGIN_NODE[id];
  return loginOk(graph.nodes[id]) || (login != null && loginOk(graph.nodes[login]));
}

/**
 * When the events hook polls next: every second while the run is live, every 15 s while it is
 * dead (no event for 10 minutes; it may still come back), every second while a login window is
 * watched, never for a finished run.
 */
export function nextPollMs(run: Pick<HuntRun, "status"> | null, dead: boolean, watch: boolean): number | null {
  if (watch) return 1000;
  if (!run || run.status !== "running") return null;
  return dead ? 15_000 : 1000;
}

/** After 3 failed event reads in a row, poll every 5 s instead of every second. */
const BACKOFF_AFTER = 3;

/**
 * When the events hook polls again after a read failed: never on 404 (the run is gone, or another
 * owner's), else 1 s, then 5 s from the third failure in a row. `status` is null for a network error.
 */
export function retryPollMs(status: number | null, failures: number): number | null {
  if (status === 404) return null;
  return failures >= BACKOFF_AFTER ? 5000 : 1000;
}

/** How long a run has gone: to its finish, to its last event when dead, else to now. */
export function runElapsedMs(run: Pick<HuntRun, "started_at" | "finished_at" | "last_event_at">, dead: boolean, now: number): number {
  const end = run.finished_at ? Date.parse(run.finished_at) : dead ? Date.parse(run.last_event_at) : now;
  return Math.max(0, end - Date.parse(run.started_at));
}

/** What a node's Run button posts, or null when it has none. The start node's Run is the header's Run hunt. */
export function runAction(def: Pick<NodeDef, "id" | "runnable" | "on">): { action: "hunt" | "source" | "refilter" | "enrich" | "rate"; node?: NodeId } | null {
  if (def.id === "start") return { action: "hunt" };
  if (!def.runnable || !def.on) return null;
  if (def.id === "refilter" || def.id === "enrich" || def.id === "rate") return { action: def.id };
  if (isSource(def.id)) return { action: "source", node: def.id };
  return null;
}

/** "#12 · hunt · terminal · 21 Dec 14:02 · done" for the run picker. */
export function runLabel(run: HuntRun): string {
  const t = new Date(run.started_at);
  const day = t.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  return `#${run.id} · ${run.kind} · ${run.origin} · ${day} ${hhmm(run.started_at)} · ${run.status}`;
}

export const RUN_KINDS: RunKind[] = ["hunt", "pipeline", "scrape", "source", "refilter", "enrich", "rate"];
