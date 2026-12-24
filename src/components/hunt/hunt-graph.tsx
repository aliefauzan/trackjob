"use client";

import "@xyflow/react/dist/style.css";
import { Background, BackgroundVariant, Controls, MiniMap, ReactFlow, type Edge, type NodeChangeset, type ReactFlowInstance } from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { NodeDef } from "@/lib/hunt/catalog";
import type { GraphState } from "@/lib/hunt/state";
import type { HuntRun, NodeId, RunKind } from "@/lib/hunt/types";
import { HuntHeader } from "./hunt-header";
import { HuntList } from "./hunt-list";
import { HuntNode, type HuntFlowNode, type HuntNodeData } from "./hunt-node";
import { useHuntControl } from "./use-hunt-control";
import { fetchRunGraph } from "./use-hunt-events";
import {
  graphEdges, initialViewport, layoutPositions, nextNode, previousRun, shownStatus, signedIn, totalNew, wireLabel,
  type RunJob, type ShownStatus,
} from "./view";

const LAYOUT_KEY = "hunt-graph-layout";
const WIDE = "(min-width: 768px)";
const JOBS_REFRESH_MS = 3000;

const NODE_TYPES = { hunt: HuntNode };

const ARIA = {
  "controls.ariaLabel": "Atur tampilan grafik",
  "controls.zoomIn.ariaLabel": "Perbesar",
  "controls.zoomOut.ariaLabel": "Perkecil",
  "controls.fitView.ariaLabel": "Paskan ke layar",
  "minimap.ariaLabel": "Peta kecil",
  "node.a11yDescription.default": "Tekan Enter atau Spasi buat memilih kotak",
};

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
        ariaLabelConfig={ARIA}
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

export function HuntGraph({ initialRuns, initialActive, nodesByKind }: { initialRuns: HuntRun[]; initialActive: HuntRun | null; nodesByKind: Record<RunKind, NodeDef[]> }) {
  const wide = useSyncExternalStore(subscribeWide, () => window.matchMedia(WIDE).matches, () => null);
  const c = useHuntControl({ initialRuns, initialActive });
  const { run, graph, viewRunId, busy, pending, now } = c;
  const [expanded, setExpanded] = useState<ReadonlySet<NodeId>>(new Set());
  const [jobs, setJobs] = useState<{ runId: number | null; byId: Record<number, RunJob> }>({ runId: null, byId: {} });
  const [prevGraphs, setPrevGraphs] = useState<Record<number, GraphState>>({});
  const [tidyKey, setTidyKey] = useState(0);
  const lastJobsFetch = useRef(0);

  const kind: RunKind = run?.kind ?? "hunt";
  const defs = nodesByKind[kind] ?? nodesByKind.hunt;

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
        // Shown as "Loker #id" until the next refresh.
      }
    }, wait);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [viewRunId, anyExpanded, jobCount]);

  // The previous finished run of the same kind, folded once, for the "+5 vs last run" deltas.
  const prev = previousRun(c.runs, run);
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
      status: shownStatus(def, view, run, c.loaded, c.dead, c.watching),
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
      onRun: c.startNode,
      onSignin: c.startSignin,
    };
  }

  if (wide === null) return <div className="card h-[560px] animate-pulse" aria-busy="true" />;

  return (
    <div>
      <HuntHeader
        run={run}
        runs={c.runs}
        selected={c.selected}
        onSelect={c.setSelected}
        dead={c.dead}
        totalNew={totalNew(graph)}
        now={now}
        busy={busy}
        pending={pending === "hunt"}
        options={c.options}
        onOptions={c.setOptions}
        onRunHunt={() => void c.startHunt()}
        onStop={() => void c.stopRun()}
        onTidy={() => setTidyKey((k) => k + 1)}
        message={c.pendingTask ? "Sudah antre. Sebentar lagi mulai…" : c.message}
        showTidy={wide}
      />
      {wide ? <HuntCanvas defs={defs} data={data} graph={graph} tidyKey={tidyKey} /> : <HuntList nodes={defs.map((d) => data[d.id])} />}
    </div>
  );
}
