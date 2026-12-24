import { foldEvents, isRunDead, type GraphState } from "./state";
import { getRun, listEvents } from "./store";
import type { HuntRun } from "./types";

const PAGE = 1000;

/** A run with all its events folded, so the page paints its numbers at once. Null when there is no such run. */
export async function loadRunState(runId: number): Promise<{ runId: number; run: HuntRun; graph: GraphState; dead: boolean } | null> {
  const run = await getRun(runId);
  if (!run) return null;
  let graph: GraphState = { lastId: 0, nodes: {} };
  for (;;) {
    const events = await listEvents(runId, graph.lastId, PAGE);
    graph = foldEvents(events, graph);
    if (events.length < PAGE) break;
  }
  return { runId, run, graph, dead: run.status === "running" && isRunDead(run.last_event_at, new Date()) };
}
