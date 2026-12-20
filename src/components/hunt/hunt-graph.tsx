"use client";

import "@xyflow/react/dist/style.css";
import { Background, BackgroundVariant, Controls, MiniMap, ReactFlow, type Edge, type NodeChangeset, type ReactFlowInstance } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { NodeDef } from "@/lib/hunt/catalog";
import type { GraphState } from "@/lib/hunt/state";
import type { HuntRun, NodeId, RunKind } from "@/lib/hunt/types";
import { DEFAULT_RUN_OPTIONS, HuntHeader, type HuntRunOptions } from "./hunt-header";
import { HuntList } from "./hunt-list";
import { HuntNode, type HuntFlowNode, type HuntNodeData } from "./hunt-node";
import { fetchRunGraph, useHuntEvents } from "./use-hunt-events";
import {
  busyReason, graphEdges, initialViewport, layoutPositions, loginOk, nextNode, previousRun, runAction, shownStatus, signedIn, totalNew, wireLabel,
  type RunJob, type ShownStatus,
} from "./view";

const LAYOUT_KEY = "hunt-graph-layout";
const WIDE = "(min-width: 768px)";
/** Following the newest run: how often to look for a new one (a terminal hunt shows within 2 s). */
const RUNS_POLL_MS = 1500;
const RUNS_POLL_BUSY_MS = 5000;
/** A queued Run whose run has not appeared by then: say so and stop waiting. */
const TASK_WAIT_MS = 60_000;
const SIGNIN_WATCH_MS = 10 * 60_000;
const JOBS_REFRESH_MS = 3000;

const NODE_TYPES = { hunt: HuntNode };

const MINIMAP_COLOR: Record<ShownStatus, string> = {
  done: "var(--success)",
  running: "var(--primary)",
  warn: "var(--warning)",
  failed: "var(--destructive)",
  rate_limited: "var(--destructive)",
  login_needed: "var(--warning)",
  queued: "var(--info)",
  skipped: "var(--fill)",
  stopped: "var(--fill)",
  off: "var(--fill)",
  idle: "var(--fill)",
  not_reached: "var(--fill)",
  loading: "var(--fill)",
  no_signal: "var(--fill)",
};

type XY = { x: number; y: number };

function subscribeWide(cb: () => void) {
  const mq = window.matchMedia(WIDE);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

function readLayout(): Record<string, XY> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(LAYOUT_KEY) ?? "{}") as Record<string, XY>;
    return Object.fromEntries(Object.entries(raw).filter(([, p]) => p && Number.isFinite(p.x) && Number.isFinite(p.y)));
  } catch {
    return {};
  }
}

/** The canvas: pan, zoom, minimap, draggable nodes whose positions are kept in localStorage. */
function HuntCanvas({ defs, data, graph, tidyKey }: { defs: NodeDef[]; data: Record<string, HuntNodeData>; graph: GraphState; tidyKey: number }) {
  const [saved, setSaved] = useState<Record<string, XY>>(readLayout);
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});
  const flow = useRef<ReactFlowInstance<HuntFlowNode> | null>(null);
  const box = useRef<HTMLDivElement | null>(null);
  const [lastTidy, setLastTidy] = useState(tidyKey);
  // "Tidy" pressed in the header: forget dragged positions (adjusting state while rendering).
  if (tidyKey !== lastTidy) {
    setLastTidy(tidyKey);
    setSaved({});
  }

  const base = useMemo(() => layoutPositions(defs), [defs]);
  const positions: Record<string, XY> = {};
  for (const def of defs) positions[def.id] = saved[def.id] ?? base[def.id];

  /** Opens at a zoom where card text is readable; pans instead of shrinking the graph to fit. */
  const readableView = (pos: Record<string, XY>, duration = 0) => {
    const rect = box.current?.getBoundingClientRect();
    if (!flow.current || !rect) return;
    void flow.current.setViewport(initialViewport(pos, { width: rect.width, height: rect.height }), { duration });
  };

  useEffect(() => {
    if (tidyKey === 0) return;
    window.localStorage.removeItem(LAYOUT_KEY);
    const t = setTimeout(() => {
      const rect = box.current?.getBoundingClientRect();
      if (flow.current && rect) void flow.current.setViewport(initialViewport(base, { width: rect.width, height: rect.height }), { duration: 300 });
    }, 50);
    return () => clearTimeout(t);
  }, [tidyKey, base]);
  const nodes: HuntFlowNode[] = defs.map((def) => ({
    id: def.id,
    type: "hunt",
    position: positions[def.id],
    measured: measured[def.id],
    data: data[def.id],
    zIndex: data[def.id].expanded ? 1000 : 0,
    draggable: true,
    selectable: false,
  }));

  const edges: Edge[] = graphEdges(defs).map((e) => {
    const up = data[e.source];
    const running = up?.status === "running";
    const label = wireLabel(e.source, graph.nodes[e.source]);
    const lit = !!graph.nodes[e.source] && up?.status !== "skipped";
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      animated: running,
      label: label ?? undefined,
      focusable: false,
      selectable: false,
      style: { stroke: running ? "var(--primary)" : lit ? "var(--muted-foreground)" : "var(--fill)", strokeWidth: running ? 2 : 1.25 },
      labelStyle: { fontSize: 11, fill: "var(--foreground)", fontFamily: "var(--font-mono)" },
      labelBgStyle: { fill: "var(--card)" },
      labelBgPadding: [4, 2] as [number, number],
      labelBgBorderRadius: 4,
    };
  });

  const onNodesChange = useCallback((changes: NodeChangeset<HuntFlowNode>) => {
    for (const c of changes) {
      if (c.type === "position" && c.position) {
        const p = c.position;
        setSaved((s) => ({ ...s, [c.id]: p }));
      } else if (c.type === "dimensions" && c.dimensions) {
        const d = c.dimensions;
        setMeasured((m) => (m[c.id]?.width === d.width && m[c.id]?.height === d.height ? m : { ...m, [c.id]: d }));
      }
    }
  }, []);

  const persist = useCallback(() => {
    setSaved((s) => {
      window.localStorage.setItem(LAYOUT_KEY, JSON.stringify(s));
      return s;
    });
  }, []);

  return (
    <div ref={box} className="card h-[calc(100dvh-15.5rem)] min-h-[640px] overflow-hidden">
      <ReactFlow<HuntFlowNode>
        nodes={nodes}
        edges={edges}
        nodeTypes={NODE_TYPES}
        onNodesChange={onNodesChange}
        onNodeDragStop={persist}
        onInit={(inst) => {
          flow.current = inst;
          readableView(positions);
        }}
        forceColorMode="light"
        nodesConnectable={false}
        elementsSelectable={false}
        edgesFocusable={false}
        deleteKeyCode={null}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        zoomOnDoubleClick={false}
        minZoom={0.2}
        maxZoom={1.5}
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1.2} color="oklch(80% 0 0)" />
        {/* Top left and bottom left: the opening view puts the start node and sources there, clear of both. */}
        <Controls position="top-left" showInteractive={false} fitViewOptions={{ padding: 0.05 }} />
        <MiniMap
          position="bottom-left"
          pannable
          zoomable
          style={{ width: 150, height: 96 }}
          nodeColor={(n) => MINIMAP_COLOR[(n.data as HuntNodeData).status]}
          nodeStrokeWidth={0}
        />
      </ReactFlow>
    </div>
  );
}

interface PendingTask {
  taskId: number;
  since: number;
}

export function HuntGraph({ initialRuns, initialActive, nodesByKind }: { initialRuns: HuntRun[]; initialActive: HuntRun | null; nodesByKind: Record<RunKind, NodeDef[]> }) {
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => null);
  const [runs, setRuns] = useState(initialRuns);
  const [active, setActive] = useState(initialActive);
  const [selected, setSelected] = useState<"live" | number>("live");
  const [pendingTask, setPendingTask] = useState<PendingTask | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ runId: number; text: string } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<NodeId>>(new Set());
  const [options, setOptions] = useState<HuntRunOptions>(DEFAULT_RUN_OPTIONS);
  const [signin, setSignin] = useState<{ node: NodeId; until: number } | null>(null);
  const [jobs, setJobs] = useState<{ runId: number | null; byId: Record<number, RunJob> }>({ runId: null, byId: {} });
  const [prevGraphs, setPrevGraphs] = useState<Record<number, GraphState>>({});
  const [now, setNow] = useState(() => Date.now());
  const [tidyKey, setTidyKey] = useState(0);
  const lastJobsFetch = useRef(0);

  const liveId = active?.id ?? runs[0]?.id ?? null;
  const viewRunId = selected === "live" ? liveId : selected;

  // Keep polling a finished run while a login window opened from it is waiting for LOGIN_OK.
  const [watching, setWatching] = useState(false);
  const events = useHuntEvents(viewRunId, { watch: watching });
  const run = events.run ?? runs.find((r) => r.id === viewRunId) ?? null;
  const graph = events.graph;
  const kind: RunKind = run?.kind ?? "hunt";
  const defs = nodesByKind[kind] ?? nodesByKind.hunt;
  const running = run?.status === "running";

  const signinDone = signin != null && (loginOk(graph.nodes[signin.node]) || now > signin.until);
  if (watching !== (signin != null && !signinDone)) setWatching(signin != null && !signinDone);

  // Clock for elapsed time and ETA, only while something is live.
  // A dead run is frozen at its last event: no clock.
  const ticking = (running && !events.dead) || watching || pendingTask != null;
  useEffect(() => {
    if (!ticking) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [ticking]);

  // Following the newest run (or waiting for a queued Run to start): look for new runs.
  const following = selected === "live" || pendingTask != null;
  useEffect(() => {
    if (!following) return;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      if (!document.hidden) {
        try {
          const res = await fetch("/api/hunt/runs", { cache: "no-store", signal: ctrl.signal });
          if (res.ok) {
            const body = (await res.json()) as { active: HuntRun | null; runs: HuntRun[] };
            setRuns(body.runs);
            setActive(body.active);
            if (pendingTask && (body.runs.some((r) => r.task_id === pendingTask.taskId) || Date.now() - pendingTask.since > TASK_WAIT_MS)) {
              if (!body.runs.some((r) => r.task_id === pendingTask.taskId)) setMessage("The worker has not started that run yet. Is the worker running (pnpm dev)?");
              else setMessage(null);
              setPendingTask(null);
              setSelected("live");
            }
          }
        } catch {
          if (ctrl.signal.aborted) return;
        }
      }
      if (!ctrl.signal.aborted) timer = setTimeout(tick, pendingTask ? 1000 : running ? RUNS_POLL_BUSY_MS : RUNS_POLL_MS);
    };
    timer = setTimeout(tick, pendingTask ? 300 : RUNS_POLL_MS);
    return () => {
      ctrl.abort();
      if (timer) clearTimeout(timer);
    };
  }, [following, pendingTask, running]);

  // Job titles and scores for expanded nodes, refreshed at most every 3 s while jobs come in.
  const jobCount = Object.values(graph.nodes).reduce((a, n) => a + (n?.jobs.length ?? 0), 0);
  const anyExpanded = expanded.size > 0;
  useEffect(() => {
    if (viewRunId == null || !anyExpanded) return;
    const ctrl = new AbortController();
    const wait = Math.max(0, lastJobsFetch.current + JOBS_REFRESH_MS - Date.now());
    const t = setTimeout(async () => {
      lastJobsFetch.current = Date.now();
      try {
        const res = await fetch(`/api/hunt/runs/${viewRunId}/jobs`, { cache: "no-store", signal: ctrl.signal });
        if (!res.ok) return;
        const body = (await res.json()) as { jobs: RunJob[] };
        setJobs({ runId: viewRunId, byId: Object.fromEntries(body.jobs.map((j) => [j.id, j])) });
      } catch {
        // Shown as "Job #id" until the next refresh.
      }
    }, wait);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [viewRunId, anyExpanded, jobCount]);

  // The previous finished run of the same kind, folded once, for the "+5 vs last run" deltas.
  const prev = previousRun(runs, run);
  const prevId = prev?.id ?? null;
  const havePrev = prevId != null && prevId in prevGraphs;
  useEffect(() => {
    if (prevId == null || havePrev) return;
    const ctrl = new AbortController();
    fetchRunGraph(prevId, undefined, ctrl.signal)
      .then((out) => setPrevGraphs((g) => ({ ...g, [prevId]: out.graph })))
      .catch(() => {});
    return () => ctrl.abort();
  }, [prevId, havePrev]);

  const busy = active ? (conflict?.runId === active.id ? conflict.text : busyReason(active)) : pendingTask ? "Starting a run…" : null;

  const post = useCallback(async (body: Record<string, unknown>, key: string) => {
    setPending(key);
    setMessage(null);
    try {
      const res = await fetch("/api/hunt/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const out = (await res.json().catch(() => ({}))) as { taskId?: number; error?: string; run?: HuntRun };
      if (res.status === 202 && typeof out.taskId === "number") {
        if (body.action !== "signin") setPendingTask({ taskId: out.taskId, since: Date.now() });
        setSelected("live");
        return true;
      }
      if (res.status === 409 && out.run) {
        setActive(out.run);
        setConflict({ runId: out.run.id, text: out.error ?? "Another run is active" });
      }
      setMessage(out.error ?? `Request failed (HTTP ${res.status})`);
    } catch {
      setMessage("Could not reach the app.");
    } finally {
      setPending(null);
    }
    return false;
  }, []);

  const onRunHunt = useCallback(() => {
    void post({ action: "hunt", options: { within: options.within, score: options.score, refilter: options.refilter, top: options.top } }, "hunt");
  }, [options, post]);

  const onRun = useCallback(
    (def: NodeDef) => {
      const a = runAction(def);
      if (!a) return;
      if (a.action === "hunt") return onRunHunt();
      void post(a.action === "source" ? { action: "source", node: a.node, options: { within: options.within } } : { action: a.action }, def.id);
    },
    [onRunHunt, options.within, post],
  );

  const onSignin = useCallback(
    async (id: NodeId, site: "threads" | "linkedin") => {
      // The login window reports onto the newest run: follow it until LOGIN_OK.
      if (await post({ action: "signin", site }, id)) setSignin({ node: site === "threads" ? "threads_login" : "linkedin_login", until: Date.now() + SIGNIN_WATCH_MS });
    },
    [post],
  );

  const onToggle = useCallback((id: NodeId) => {
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const next = nextNode(defs, graph, run);
  const jobsById = jobs.runId === viewRunId ? jobs.byId : {};
  const prevGraph = prevId != null ? prevGraphs[prevId] : undefined;
  const data: Record<string, HuntNodeData> = {};
  for (const def of defs) {
    const view = graph.nodes[def.id];
    data[def.id] = {
      def,
      view,
      status: shownStatus(def, view, run, events.loaded, events.dead, watching),
      signedIn: signedIn(def.id, graph),
      isNext: next === def.id,
      expanded: expanded.has(def.id),
      run,
      prevView: prevGraph?.nodes[def.id],
      prevRunId: prevId,
      jobs: jobsById,
      busy,
      pending: pending === def.id || (def.id === "start" && pending === "hunt"),
      now,
      onToggle,
      onRun,
      onSignin,
    };
  }

  if (wide === null) return <div className="card h-[560px] animate-pulse" aria-busy="true" />;

  return (
    <div>
      <HuntHeader
        run={run}
        runs={runs}
        selected={selected}
        onSelect={setSelected}
        dead={events.dead}
        totalNew={totalNew(graph)}
        now={now}
        busy={busy}
        pending={pending === "hunt"}
        options={options}
        onOptions={setOptions}
        onRunHunt={onRunHunt}
        onStop={async () => {
          if (!run) return;
          const res = await fetch(`/api/hunt/runs/${run.id}/stop`, { method: "POST" }).catch(() => null);
          if (!res || res.status !== 202) setMessage("That run is no longer active.");
          else setMessage(null);
        }}
        onTidy={() => setTidyKey((k) => k + 1)}
        message={pendingTask ? "Queued. Waiting for the worker to start the run…" : message}
        showTidy={wide}
      />
      {wide ? <HuntCanvas defs={defs} data={data} graph={graph} tidyKey={tidyKey} /> : <HuntList nodes={defs.map((d) => data[d.id])} />}
    </div>
  );
}
