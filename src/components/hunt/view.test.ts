import { describe, expect, it } from "vitest";
import { searchConfigSchema } from "@/lib/config";
import { graphNodes, type NodeDef } from "@/lib/hunt/catalog";
import { emptyNode, foldEvents } from "@/lib/hunt/state";
import type { HuntEvent, HuntRun, NodeId, NodeView } from "@/lib/hunt/types";
import {
  busyReason, graphEdges, initialViewport, insertedDelta, layoutPositions, loginOk, mainMetric, nextNode, nextPollMs, NODE_H, NODE_W, retryPollMs,
  previousRun, rateProgress, READABLE_ZOOM, runAction, runElapsedMs, scoreHistogram, shownStatus, signedIn, STATUS_LABEL, STATUS_TONE,
  subTable, topReasons,
  totalNew, wireLabel,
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
  it("a node left running or queued by a run that ended or went dead shows no signal", () => {
    for (const status of ["running", "queued"] as const) {
      expect(shownStatus(def("kalibrr"), view({ status }), run({ status: "done" }))).toBe("no_signal");
      expect(shownStatus(def("kalibrr"), view({ status }), run({ status: "stopped" }))).toBe("no_signal");
      expect(shownStatus(def("kalibrr"), view({ status }), run({ status: "running" }), true, true)).toBe("no_signal");
      expect(shownStatus(def("kalibrr"), view({ status }), run({ status: "running" }))).toBe(status);
    }
    expect(shownStatus(def("kalibrr"), view({ status: "done" }), run({ status: "running" }), true, true)).toBe("done");
    // A login window opened from this page still reports onto a finished run.
    expect(shownStatus(def("linkedin_login"), view({ status: "running" }), run({ status: "done" }), true, false, true)).toBe("running");
    expect(STATUS_TONE.no_signal).not.toContain("animate-pulse");
    expect(STATUS_LABEL.no_signal).toBe("terputus");
  });
  it("loading until the first events page is in, never not reached before that", () => {
    expect(shownStatus(def("kalibrr"), undefined, run({ status: "done" }), false)).toBe("loading");
    expect(shownStatus(def("kalibrr", { on: false }), undefined, run(), false)).toBe("off");
    expect(shownStatus(def("kalibrr"), view({ status: "done" }), run(), false)).toBe("done");
  });
});

describe("mainMetric and wireLabel", () => {
  it("sources show inserted", () => {
    const v = view({ counts: { ...emptyNode().counts, seen: 40, inserted: 34 } });
    expect(mainMetric("jobstreet", v)).toEqual({ value: "34", label: "baru" });
    expect(wireLabel("jobstreet", v)).toBe("34 baru");
  });
  it("later nodes show what they did", () => {
    expect(mainMetric("refilter", view({ counts: { ...emptyNode().counts, seen: 34, filtered: 5 } }))?.value).toBe("5");
    expect(mainMetric("enrich", view({ subs: { linkedin: { updated: 3 }, ads: { updated: 4, failed: 1 } } }))?.value).toBe("7");
    expect(mainMetric("shortlist", view({ extra: { total: 29 }, jobs: [1, 2] }))).toEqual({ value: "29", label: "loker baru" });
    expect(mainMetric("shortlist", view({ extra: { shortlisted: 8 } }))).toEqual({ value: "8", label: "terpilih" });
    expect(wireLabel("refilter", view({ counts: { ...emptyNode().counts, seen: 34, filtered: 5 } }))).toBe("5 dibuang");
    expect(wireLabel("rate", view({ counts: { ...emptyNode().counts, seen: 9 }, jobs: [1, 2, 3] }))).toBe("3 dinilai");
  });
  it("nothing before a node has events, and the start wire has no label", () => {
    expect(mainMetric("kalibrr", undefined)).toBeNull();
    expect(wireLabel("start", view({ extra: { within: "day" } }))).toBeNull();
    expect(wireLabel("refilter", view({ status: "skipped" }))).toBeNull();
  });
});

describe("layoutPositions", () => {
  it("one column per stage, sources in pipeline order down two sub-columns, other columns centred", () => {
    const defs = graphNodes(searchConfigSchema.parse({ queries: [{ keywords: "Akuntan" }], extraSources: { kalibrr: true, jobstreet: true } }), "hunt");
    const pos = layoutPositions(defs);
    expect(Object.keys(pos).sort()).toEqual(defs.map((d) => d.id).sort());
    const sources = defs.filter((d) => d.column === 1);
    const half = Math.ceil(sources.length / 2);
    const [a, b] = [sources.slice(0, half), sources.slice(half)];
    for (const lane of [a, b]) {
      for (let i = 1; i < lane.length; i++) expect(pos[lane[i].id].y).toBeGreaterThan(pos[lane[i - 1].id].y);
      expect(new Set(lane.map((d) => pos[d.id].x)).size).toBe(1);
    }
    expect(pos[b[0].id].x).toBeGreaterThan(pos[a[0].id].x);
    expect(pos[a[0].id].x).toBeGreaterThan(pos.start.x);
    expect(pos.refilter.x).toBeGreaterThan(pos[b[0].id].x);
    expect(pos.shortlist.x).toBeGreaterThan(pos.rate.x);
    expect(pos.start.y).toBeGreaterThan(pos[a[0].id].y);
  });
  it("pipeline runs stack expire with start and tailor_notify with shortlist", () => {
    const pos = layoutPositions(graphNodes(searchConfigSchema.parse({ queries: [{ keywords: "Akuntan" }] }), "pipeline"));
    expect(pos.expire.x).toBe(pos.start.x);
    expect(pos.start.y).toBeGreaterThan(pos.expire.y);
    expect(pos.tailor_notify.x).toBe(pos.shortlist.x);
  });
});

describe("initialViewport", () => {
  const defs = graphNodes(searchConfigSchema.parse({ queries: [{ keywords: "Akuntan" }], extraSources: { kalibrr: true, jobstreet: true } }), "hunt");
  const pos = layoutPositions(defs);
  it("a 1211x908 window: readable zoom, anchored top left (start and sources first)", () => {
    // Canvas about 890 x 640 css px on that window.
    const vp = initialViewport(pos, { width: 890, height: 640 });
    expect(vp.zoom).toBe(READABLE_ZOOM);
    // A 12 px status chip renders at about 11 px or more.
    expect(12 * vp.zoom).toBeGreaterThanOrEqual(11);
    expect(pos.start.x * vp.zoom + vp.x).toBeGreaterThanOrEqual(0);
    expect(vp.y).toBe(16);
  });
  it("a screen big enough fits and centres everything, never above zoom 1", () => {
    const vp = initialViewport(pos, { width: 5000, height: 4000 });
    expect(vp.zoom).toBe(1);
    const xs = Object.values(pos).map((p) => p.x);
    const left = Math.min(...xs) * vp.zoom + vp.x;
    const right = (Math.max(...xs) + NODE_W) * vp.zoom + vp.x;
    expect(Math.round(left)).toBe(Math.round(5000 - right));
    const ys = Object.values(pos).map((p) => p.y);
    expect(Math.round(Math.min(...ys) * vp.zoom + vp.y)).toBe(Math.round(4000 - ((Math.max(...ys) + NODE_H) * vp.zoom + vp.y)));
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
  it("busy reason says when and from where; LOGIN_OK is read from the node's note", () => {
    expect(busyReason(run({ id: 12, origin: "terminal" }))).toMatch(/^Pencarian lain lagi jalan, mulai \d\d\.\d\d dari terminal\.$/);
    expect(busyReason(null)).toBeNull();
    expect(loginOk(view({ status: "done", now: "LOGIN_OK threads" }))).toBe(true);
    expect(loginOk(view({ status: "login_needed", now: "LOGIN_NEEDED threads" }))).toBe(false);
  });
  it("LOGIN_OK on the login node counts for its source (Run again on Threads / LinkedIn)", () => {
    const g = foldEvents([ev("threads_login", "state", { status: "done", note: "LOGIN_OK threads" })]);
    expect(signedIn("threads", g)).toBe(true);
    expect(signedIn("threads_login", g)).toBe(true);
    expect(signedIn("linkedin_guest", g)).toBe(false);
    expect(signedIn("kalibrr", g)).toBe(false);
    const l = foldEvents([ev("linkedin_login", "state", { status: "done", note: "LOGIN_OK linkedin" })]);
    expect(signedIn("linkedin_guest", l)).toBe(true);
  });
});

describe("dead runs", () => {
  it("poll every second while live, every 15 s while dead, never once finished unless watched", () => {
    expect(nextPollMs(run({ status: "running" }), false, false)).toBe(1000);
    expect(nextPollMs(run({ status: "running" }), true, false)).toBe(15_000);
    expect(nextPollMs(run({ status: "done" }), false, false)).toBeNull();
    expect(nextPollMs(run({ status: "done" }), false, true)).toBe(1000);
    expect(nextPollMs(null, false, false)).toBeNull();
  });
  it("a failed read is retried (1 s, then 5 s after 3 failures in a row) and stops only on 404", () => {
    expect(retryPollMs(404, 1)).toBeNull();
    for (const status of [500, 502, 524, 401, null]) {
      expect(retryPollMs(status, 1)).toBe(1000);
      expect(retryPollMs(status, 2)).toBe(1000);
      expect(retryPollMs(status, 3)).toBe(5000);
      expect(retryPollMs(status, 10)).toBe(5000);
    }
  });
  it("elapsed stops at the last event of a dead run", () => {
    const r = run({ status: "running", started_at: "2026-12-21T07:00:00.000Z", last_event_at: "2026-12-21T07:05:00.000Z", finished_at: null });
    const now = Date.parse("2026-12-21T09:00:00.000Z");
    expect(runElapsedMs(r, true, now)).toBe(5 * 60_000);
    expect(runElapsedMs(r, false, now)).toBe(2 * 3_600_000);
    expect(runElapsedMs({ ...r, finished_at: "2026-12-21T07:02:00.000Z" }, false, now)).toBe(2 * 60_000);
  });
});
