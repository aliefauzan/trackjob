"use client";

import { useEffect, useState } from "react";
import { foldEvents, type GraphState } from "@/lib/hunt/state";
import type { HuntEvent, HuntRun } from "@/lib/hunt/types";
import { nextPollMs, retryPollMs } from "./view";

const PAGE = 1000;
const EMPTY: GraphState = { lastId: 0, nodes: {} };

interface EventsPage {
  run: HuntRun;
  events: HuntEvent[];
  dead: boolean;
}

/** One run as read so far. */
export interface RunState {
  runId: number;
  run: HuntRun;
  graph: GraphState;
  dead: boolean;
}

/** A non-OK answer from the events route. */
export class EventsReadError extends Error {
  constructor(public status: number) {
    super(`Reading hunt events failed (HTTP ${status})`);
    this.name = "EventsReadError";
  }
}

/**
 * Reads every event of a run after `after`, a page of 1000 at a time, and folds them onto `graph`.
 * Throws `EventsReadError` on a non-OK answer.
 */
export async function fetchRunGraph(runId: number, graph: GraphState = EMPTY, signal?: AbortSignal): Promise<{ run: HuntRun; graph: GraphState; dead: boolean }> {
  let run: HuntRun | null = null;
  let dead = false;
  for (;;) {
    const res = await fetch(`/api/hunt/runs/${runId}/events?after=${graph.lastId}`, { cache: "no-store", signal });
    if (!res.ok) throw new EventsReadError(res.status);
    const page = (await res.json()) as EventsPage;
    run = page.run;
    dead = page.dead;
    graph = foldEvents(page.events, graph);
    if (page.events.length < PAGE) break;
  }
  return { run: run!, graph, dead };
}

/**
 * Live state of one hunt run. Polls every second while the run is `running` (paging with `after`
 * until fewer than 1000 events come back) and stops when it ends. A finished run is read once.
 * A dead run (no event for 10 minutes) is polled every 15 s instead. `watch` keeps polling a
 * finished run (a login window opened from it reports onto it). A failed read is retried (every
 * second, then every 5 s) except a 404: the run is gone. `loaded` is false until the first
 * events page of `runId` is in. `initial` is a run the server already read: it shows at once and
 * only its newer events are fetched.
 */
export function useHuntEvents(runId: number | null, opts: { watch?: boolean; initial?: RunState | null } = {}): { run: HuntRun | null; graph: GraphState; dead: boolean; loaded: boolean } {
  const [state, setState] = useState<{ runId: number | null; run: HuntRun | null; graph: GraphState; dead: boolean }>(opts.initial ?? { runId: null, run: null, graph: EMPTY, dead: false });
  const watch = !!opts.watch;
  const [initial] = useState(opts.initial);

  useEffect(() => {
    if (runId == null) return;
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let graph = initial?.runId === runId ? initial.graph : EMPTY;
    let last: HuntRun | null = null;
    let dead = false;
    let failures = 0;

    const tick = async () => {
      timer = null;
      let wait: number | null;
      try {
        const out = await fetchRunGraph(runId, graph, ctrl.signal);
        if (ctrl.signal.aborted) return;
        failures = 0;
        graph = out.graph;
        last = out.run;
        dead = out.dead;
        setState({ runId, run: out.run, graph: out.graph, dead: out.dead });
        wait = nextPollMs(last, dead, watch);
      } catch (e) {
        if (ctrl.signal.aborted) return;
        // 404: the run is gone (deleted, or another owner's). Anything else (500, a tunnel 502/524,
        // a network blip): try again.
        wait = retryPollMs(e instanceof EventsReadError ? e.status : null, ++failures);
        if (wait == null && !last) setState({ runId, run: null, graph: EMPTY, dead: false });
      }
      if (wait != null) timer = setTimeout(tick, wait);
    };
    void tick();
    return () => {
      ctrl.abort();
      if (timer) clearTimeout(timer);
    };
  }, [runId, watch, initial]);

  // State from an earlier run id is never shown for the current one.
  if (state.runId !== runId || runId == null) return { run: null, graph: EMPTY, dead: false, loaded: runId == null };
  return { run: state.run, graph: state.graph, dead: state.dead, loaded: true };
}
