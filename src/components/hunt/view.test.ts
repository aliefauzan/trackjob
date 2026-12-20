import { describe, expect, it } from "vitest";
import { searchConfigSchema } from "@/lib/config";
import { graphNodes, type NodeDef } from "@/lib/hunt/catalog";
import { emptyNode, foldEvents } from "@/lib/hunt/state";
import type { HuntEvent, HuntRun, NodeId, NodeView } from "@/lib/hunt/types";
import {
  busyReason, graphEdges, insertedDelta, layoutPositions, loginOk, mainMetric, nextNode, previousRun, rateProgress,
  runAction, scoreHistogram, shownStatus, subTable, topReasons, totalNew, wireLabel,
} from "./view";

const view = (over: Partial<NodeView> = {}): NodeView => ({ ...emptyNode(), ...over });
const def = (id: NodeId, over: Partial<NodeDef> = {}): NodeDef => ({ id, label: id, column: 1, on: true, runnable: true, paid: false, settingsHref: null, ...over });
const run = (over: Partial<HuntRun> = {}): HuntRun => ({
  id: 1, kind: "hunt", origin: "button", task_id: null, params: {}, status: "done", started_at: "2026-12-21T07:02:00.000Z",
  finished_at: null, last_event_at: "2026-12-21T07:05:00.000Z", stop_requested: false, totals: {}, ...over,
});
let seq = 0;
const ev = (node: NodeId, kind: HuntEvent["kind"], data: Record<string, unknown>): HuntEvent => ({ id: ++seq, run_id: 1, node, kind, data, at: "2026-12-21T07:03:00.000Z" });

describe("shownStatus", () => {
  it("a node's own status wins", () => {
    expect(shownStatus(def("kalibrr", { on: false }), view({ status: "done" }), run())).toBe("done");
  });
  it("no events: off, idle while running or before any run, not reached once the run ended", () => {
    expect(shownStatus(def("kalibrr", { on: false }), undefined, run())).toBe("off");
    expect(shownStatus(def("kalibrr"), undefined, null)).toBe("idle");
    expect(shownStatus(def("kalibrr"), undefined, run({ status: "running" }))).toBe("idle");
    expect(shownStatus(def("kalibrr"), undefined, run({ status: "stopped" }))).toBe("not_reached");
    expect(shownStatus(def("kalibrr"), undefined, run({ status: "done" }))).toBe("not_reached");
  });
});

describe("mainMetric and wireLabel", () => {
  it("sources show inserted", () => {
    const v = view({ counts: { ...emptyNode().counts, seen: 40, inserted: 34 } });
    expect(mainMetric("jobstreet", v)).toEqual({ value: "34", label: "new" });
    expect(wireLabel("jobstreet", v)).toBe("34 new");
  });
  it("later nodes show what they did", () => {
    expect(mainMetric("refilter", view({ counts: { ...emptyNode().counts, seen: 34, filtered: 5 } }))?.value).toBe("5");
    expect(mainMetric("enrich", view({ subs: { linkedin: { updated: 3 }, ads: { updated: 4, failed: 1 } } }))?.value).toBe("7");
    expect(mainMetric("shortlist", view({ extra: { total: 29 }, jobs: [1, 2] }))).toEqual({ value: "29", label: "new jobs" });
    expect(mainMetric("shortlist", view({ extra: { shortlisted: 8 } }))).toEqual({ value: "8", label: "shortlisted" });
    expect(wireLabel("refilter", view({ counts: { ...emptyNode().counts, seen: 34, filtered: 5 } }))).toBe("5 removed");
    expect(wireLabel("rate", view({ counts: { ...emptyNode().counts, seen: 9 }, jobs: [1, 2, 3] }))).toBe("3 rated");
  });
  it("nothing before a node has events, and the start wire has no label", () => {
    expect(mainMetric("kalibrr", undefined)).toBeNull();
    expect(wireLabel("start", view({ extra: { within: "day" } }))).toBeNull();
    expect(wireLabel("refilter", view({ status: "skipped" }))).toBeNull();
  });
});

describe("layoutPositions", () => {
  it("one column per stage, sources in order, other columns centred", () => {
    const defs = graphNodes(searchConfigSchema.parse({ extraSources: { kalibrr: true, jobstreet: true } }), "hunt");
    const pos = layoutPositions(defs);
    expect(Object.keys(pos).sort()).toEqual(defs.map((d) => d.id).sort());
    const sources = defs.filter((d) => d.column === 1);
    for (let i = 1; i < sources.length; i++) expect(pos[sources[i].id].y).toBeGreaterThan(pos[sources[i - 1].id].y);
    expect(pos.refilter.x).toBeGreaterThan(pos.kalibrr.x);
    expect(pos.shortlist.x).toBeGreaterThan(pos.rate.x);
    expect(pos.start.y).toBeGreaterThan(pos[sources[0].id].y);
  });
  it("pipeline runs stack expire with start and tailor_notify with shortlist", () => {
    const pos = layoutPositions(graphNodes(searchConfigSchema.parse({}), "pipeline"));
    expect(pos.expire.x).toBe(pos.start.x);
    expect(pos.start.y).toBeGreaterThan(pos.expire.y);
    expect(pos.tailor_notify.x).toBe(pos.shortlist.x);
  });
});

describe("graphEdges", () => {
  it("wires only sources that are on, then the chain", () => {
    const edges = graphEdges([def("start", { column: 0 }), def("kalibrr"), def("glints", { on: false }), def("refilter", { column: 2 }), def("enrich", { column: 3 }), def("rate", { column: 4 }), def("shortlist", { column: 5 })]);
    const ids = edges.map((e) => e.id);
    expect(ids).toContain("start->kalibrr");
    expect(ids).toContain("kalibrr->refilter");
    expect(ids.some((id) => id.includes("glints"))).toBe(false);
    expect(ids).toEqual(expect.arrayContaining(["refilter->enrich", "enrich->rate", "rate->shortlist"]));
  });
});

describe("nextNode", () => {
  const defs = [def("start", { column: 0 }), def("kalibrr"), def("glints", { on: false }), def("jobstreet"), def("refilter", { column: 2 })];
  it("the first node that is on after the last one with events, while running and nothing runs", () => {
    const g = foldEvents([ev("start", "state", { status: "done" }), ev("kalibrr", "state", { status: "done" })]);
    expect(nextNode(defs, g, run({ status: "running" }))).toBe("jobstreet");
  });
  it("none while a node runs or once the run ended", () => {
    const g = foldEvents([ev("kalibrr", "state", { status: "running" })]);
    expect(nextNode(defs, g, run({ status: "running" }))).toBeNull();
    expect(nextNode(defs, foldEvents([]), run({ status: "done" }))).toBeNull();
  });
});

describe("rateProgress", () => {
  it("n of total, percent and ETA from the Scored line", () => {
    const v = view({ status: "running", now: "Scored 5/20", startedAt: "2026-12-21T07:00:00.000Z", counts: { ...emptyNode().counts, seen: 20, errors: 1 } });
    const p = rateProgress(v, Date.parse("2026-12-21T07:00:50.000Z"));
    expect(p).toEqual({ done: 5, total: 20, percent: 25, etaMs: 150_000, failed: 1 });
  });
  it("a finished node is complete with no ETA", () => {
    const v = view({ status: "done", endedAt: "2026-12-21T07:05:00.000Z", counts: { ...emptyNode().counts, seen: 20 } });
    expect(rateProgress(v)).toMatchObject({ done: 20, total: 20, percent: 100, etaMs: null });
  });
});

describe("scoreHistogram", () => {
  it("ten buckets of 10, 100 in the last, nulls ignored", () => {
    expect(scoreHistogram([0, 9, 10, 55, 99, 100, null, undefined])).toEqual([2, 1, 0, 0, 0, 1, 0, 0, 0, 2]);
  });
});

describe("topReasons and subTable", () => {
  it("top 3 reasons, most first", () => {
    expect(topReasons({ a: 1, b: 5, c: 3, d: 2 })).toEqual([["b", 5], ["c", 3], ["d", 2]]);
  });
  it("renders remote (fetched/matched/...) and ats (node count keys) rows alike", () => {
    const t = subTable({ RemoteOK: { fetched: 50, matched: 4, inserted: 2, skipped: 2 }, Stripe: { seen: 3, inserted: 1, known: 2 } });
    expect(t.columns).toEqual(["fetched", "matched", "seen", "inserted", "known", "skipped"]);
    expect(t.rows.map((r) => r.name)).toEqual(["RemoteOK", "Stripe"]);
  });
});

describe("previousRun, insertedDelta, totalNew", () => {
  it("the finished run of the same kind just before", () => {
    const runs = [run({ id: 9, status: "running" }), run({ id: 8, kind: "source" }), run({ id: 7 }), run({ id: 5 })];
    expect(previousRun(runs, run({ id: 9 }))?.id).toBe(7);
    expect(previousRun(runs, run({ id: 5 }))).toBeNull();
  });
  it("signed delta of inserted", () => {
    const v = (n: number) => view({ counts: { ...emptyNode().counts, inserted: n } });
    expect(insertedDelta(v(12), v(7))).toBe("+5");
    expect(insertedDelta(v(4), v(7))).toBe("−3");
    expect(insertedDelta(v(4), v(4))).toBe("±0");
    expect(insertedDelta(v(4), undefined)).toBeNull();
  });
  it("total new is the sum of the sources' inserted", () => {
    const g = foldEvents([ev("kalibrr", "count", { key: "inserted", n: 3 }), ev("ats", "count", { key: "inserted", n: 2 }), ev("refilter", "count", { key: "inserted", n: 9 })]);
    expect(totalNew(g)).toBe(5);
  });
});

describe("buttons", () => {
  it("Run actions per node; none on Firecrawl, login nodes and off nodes", () => {
    expect(runAction(def("start", { runnable: false }))).toEqual({ action: "hunt" });
    expect(runAction(def("kalibrr"))).toEqual({ action: "source", node: "kalibrr" });
    expect(runAction(def("rate"))).toEqual({ action: "rate" });
    expect(runAction(def("firecrawl", { runnable: false, paid: true }))).toBeNull();
    expect(runAction(def("threads_login", { runnable: false }))).toBeNull();
    expect(runAction(def("kalibrr", { on: false, runnable: false }))).toBeNull();
    expect(runAction(def("shortlist", { runnable: false }))).toBeNull();
  });
  it("busy reason names the run; LOGIN_OK is read from the node's note", () => {
    expect(busyReason(run({ id: 12, origin: "terminal" }))).toMatch(/^Another hunt is running \(run #12, started \d\d:\d\d from the terminal\)\.$/);
    expect(busyReason(null)).toBeNull();
    expect(loginOk(view({ status: "done", now: "LOGIN_OK threads" }))).toBe(true);
    expect(loginOk(view({ status: "login_needed", now: "LOGIN_NEEDED threads" }))).toBe(false);
  });
});
