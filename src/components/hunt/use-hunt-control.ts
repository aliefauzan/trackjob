"use client";

import { useCallback, useEffect, useState } from "react";
import type { NodeDef } from "@/lib/hunt/catalog";
import type { HuntRun, NodeId } from "@/lib/hunt/types";
import { DEFAULT_RUN_OPTIONS, type HuntRunOptions } from "./options";
import { useHuntEvents, type RunState } from "./use-hunt-events";
import { busyReason, loginOk, runAction } from "./view";

/** Following the newest run: how often to look for a new one (a terminal hunt shows within 2 s). */
const RUNS_POLL_MS = 1500;
const RUNS_POLL_BUSY_MS = 5000;
/** A queued Run whose run has not appeared by then: say so and stop waiting. */
const TASK_WAIT_MS = 60_000;
const SIGNIN_WATCH_MS = 10 * 60_000;

interface PendingTask {
  taskId: number;
  since: number;
}

type StartAnswer = { ok: true; taskId: number } | { ok: false; status: number | null; error: string; run?: HuntRun };

/** Queues a run through the app. The worker takes the real lock. Used by every button that starts one. */
export async function requestRun(body: Record<string, unknown>): Promise<StartAnswer> {
  try {
    const res = await fetch("/api/hunt/run", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const out = (await res.json().catch(() => ({}))) as { taskId?: number; run?: HuntRun; reason?: string };
    if (res.status === 202 && typeof out.taskId === "number") return { ok: true, taskId: out.taskId };
    if (res.status === 409) return { ok: false, status: 409, error: out.run ? busyReason(out.run)! : "Pencarian lain sudah antre. Tunggu sebentar.", run: out.run };
    if (out.reason === "keywords") return { ok: false, status: res.status, error: "Belum ada kata kunci, jadi TrackJob nggak tau mau cari loker apa. Isi dulu di Pengaturan, Kata kunci." };
    return { ok: false, status: res.status, error: `Belum bisa mulai (HTTP ${res.status}).` };
  } catch {
    return { ok: false, status: null, error: "TrackJob nggak bisa dihubungi. Cek dia masih jalan." };
  }
}

export const huntBody = (o: HuntRunOptions) => ({ action: "hunt", options: { within: o.within, score: o.score, refilter: o.refilter, top: o.top } });

/**
 * Everything the two views of /hunt share: which run is on screen, its live state, finding new runs,
 * and starting, stopping and signing in.
 */
export function useHuntControl({ initialRuns, initialActive, initialSelected = "live", initialState, latest = (runs) => runs[0], serverNow }: {
  initialRuns: HuntRun[];
  initialActive: HuntRun | null;
  initialSelected?: "live" | number;
  /** The run the server already read, so its numbers are on the first paint. */
  initialState?: RunState | null;
  /** The run "live" shows while nothing is running. */
  latest?: (runs: HuntRun[]) => HuntRun | undefined;
  serverNow?: number;
}) {
  const [runs, setRuns] = useState(initialRuns);
  const [active, setActive] = useState(initialActive);
  const [selected, setSelected] = useState<"live" | number>(initialSelected);
  const [pendingTask, setPendingTask] = useState<PendingTask | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [options, setOptions] = useState<HuntRunOptions>(DEFAULT_RUN_OPTIONS);
  const [signin, setSignin] = useState<{ node: NodeId; until: number } | null>(null);
  const [now, setNow] = useState(() => serverNow ?? Date.now());

  const liveId = active?.id ?? latest(runs)?.id ?? null;
  const viewRunId = selected === "live" ? liveId : selected;

  // Keep polling a finished run while a login window opened from it is waiting for LOGIN_OK.
  const [watching, setWatching] = useState(false);
  const events = useHuntEvents(viewRunId, { watch: watching, initial: initialState });
  const run = events.run ?? runs.find((r) => r.id === viewRunId) ?? null;
  const graph = events.graph;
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
            const started = pendingTask && body.runs.some((r) => r.task_id === pendingTask.taskId);
            if (pendingTask && (started || Date.now() - pendingTask.since > TASK_WAIT_MS)) {
              setMessage(started ? null : "Belum mulai juga. Cek TrackJob masih jalan di laptop lo (pnpm launch).");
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

  /** Why nothing can be started now, or null. */
  const busy = active ? busyReason(active) : pendingTask ? "Pencarian lagi disiapin." : null;

  const post = useCallback(async (body: Record<string, unknown>, key: string) => {
    setPending(key);
    setMessage(null);
    const out = await requestRun(body);
    if (out.ok) {
      if (body.action !== "signin") setPendingTask({ taskId: out.taskId, since: Date.now() });
      setSelected("live");
    } else {
      if (out.run) setActive(out.run);
      setMessage(out.error);
    }
    setPending(null);
    return out.ok;
  }, []);

  const startHunt = useCallback((o: HuntRunOptions = options) => post(huntBody(o), "hunt"), [options, post]);

  const startNode = useCallback(
    (def: NodeDef) => {
      const a = runAction(def);
      if (!a) return;
      if (a.action === "hunt") return void startHunt();
      void post(a.action === "source" ? { action: "source", node: a.node, options: { within: options.within } } : { action: a.action }, def.id);
    },
    [startHunt, options.within, post],
  );

  const startSignin = useCallback(
    async (id: NodeId, site: "threads" | "linkedin") => {
      // The login window reports onto the newest run: follow it until LOGIN_OK.
      if (await post({ action: "signin", site }, id)) setSignin({ node: site === "threads" ? "threads_login" : "linkedin_login", until: Date.now() + SIGNIN_WATCH_MS });
    },
    [post],
  );

  const stopRun = async () => {
    if (!run) return;
    const res = await fetch(`/api/hunt/runs/${run.id}/stop`, { method: "POST" }).catch(() => null);
    setMessage(!res || res.status !== 202 ? "Pencarian itu sudah nggak jalan." : null);
  };

  return {
    runs, active, selected, setSelected, viewRunId, run, graph, running, dead: events.dead, loaded: events.loaded, watching,
    pendingTask, pending, message, busy, options, setOptions, now, startHunt, startNode, startSignin, stopRun,
  };
}
