"use client";

import { useEffect, useState } from "react";
import { foldEvents, type GraphState } from "@/lib/hunt/state";
import type { HuntEvent, HuntRun } from "@/lib/hunt/types";
import { nextPollMs } from "./view";

const RETRY_MS = 1000;
const PAGE = 1000;
const EMPTY: GraphState = { lastId: 0, nodes: {} };

interface EventsPage {
  run: HuntRun;
  events: HuntEvent[];
  dead: boolean;
}

/** Reads every event of a run after `after`, a page of 1000 at a time, and folds them onto `graph`. */
export async function fetchRunGraph(runId: number, graph: GraphState = EMPTY, signal?: AbortSignal): Promise<{ run: HuntRun; graph: GraphState; dead: boolean } | null> {
  let run: HuntRun | null = null;
  let dead = false;
  for (;;) {
    const res = await fetch(`/api/hunt/runs/${runId}/events?after=${graph.lastId}`, { cache: "no-store", signal });
    if (!res.ok) return null;
    const page = (await res.json()) as EventsPage;
    run = page.run;
    dead = page.dead;
    graph = foldEvents(page.events, graph);
    if (page.events.length < PAGE) break;
  }
  return { run, graph, dead };
}

/**
 * Live state of one hunt run. Polls every second while the run is `running` (paging with `after`
 * until fewer than 1000 events come back) and stops when it ends. A finished run is read once.
 * A dead run (no event for 10 minutes) is polled every 15 s instead. `watch` keeps polling a
 * finished run (a login window opened from it reports onto it). `loaded` is false until the first
 * events page of `runId` is in.
 */
export function useHuntEvents(runId: number | null, opts: { watch?: boolean } = {}): { run: HuntRun | null; graph: GraphState; dead: boolean; loaded: boolean } {
  const [state, setState] = useState<{ runId: number | null; run: HuntRun | null; graph: GraphState; dead: boolean }>({ runId: null, run: null, graph: EMPTY, dead: false });
  const watch = !!opts.watch;

  useEffect(() => {
    if (runId == null) return;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let graph = EMPTY;
    let last: HuntRun | null = null;
    let dead = false;

    const tick = async () => {
      timer = null;
      try {
        const out = await fetchRunGraph(runId, graph, ctrl.signal);
        if (ctrl.signal.aborted) return;
        if (out) {
          graph = out.graph;
          last = out.run;
          dead = out.dead;
          setState({ runId, run: out.run, graph: out.graph, dead: out.dead });
        } else if (!last) {
          // The run is gone (deleted, or another owner's): show nothing and stop.
          setState({ runId, run: null, graph: EMPTY, dead: false });
          return;
        }
      } catch {
        if (ctrl.signal.aborted) return;
        // A network blip: try again on the next tick.
      }
      const wait = last ? nextPollMs(last, dead, watch) : RETRY_MS;
      if (wait != null) timer = setTimeout(tick, wait);
    };
    void tick();
    return () => {
      ctrl.abort();
      if (timer) clearTimeout(timer);
    };
  }, [runId, watch]);

  // State from an earlier run id is never shown for the current one.
  if (state.runId !== runId || runId == null) return { run: null, graph: EMPTY, dead: false, loaded: runId == null };
  return { run: state.run, graph: state.graph, dead: state.dead, loaded: true };
}
