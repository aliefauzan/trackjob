import { describe, expect, it } from "vitest";
import { searchConfigSchema } from "@/lib/config";
import { graphNodes } from "@/lib/hunt/catalog";
import { foldEvents } from "@/lib/hunt/state";
import type { HuntEvent, HuntRun, NodeId } from "@/lib/hunt/types";
import { boardNames, droppedCount, latestSearch, nothingFound, runOutcome, runSteps, runTitle, siteRows, siteText, spell, usualDuration, type RunView } from "./sites";

let seq = 0;
const ev = (node: NodeId, kind: HuntEvent["kind"], data: Record<string, unknown> = {}): HuntEvent => ({ id: ++seq, run_id: 1, node, kind, data, at: "2026-12-21T07:03:00.000Z" });
const state = (node: NodeId, status: string, note?: string) => ev(node, "state", { status, note });
const run = (over: Partial<HuntRun> = {}): HuntRun => ({
  id: 1, kind: "hunt", origin: "button", task_id: null, params: {}, status: "running", started_at: "2026-12-21T07:00:00.000Z",
  finished_at: null, last_event_at: "2026-12-21T07:05:00.000Z", stop_requested: false, totals: {}, ...over,
});
const cfg = searchConfigSchema.parse({ queries: [{ keywords: "Akuntan" }], remoteBoards: { sources: ["remotive", "remoteok"] }, extraSources: { kalibrr: true, boards: { dealls: true, techinasia: true } } });
const view = (events: HuntEvent[], over: Partial<RunView> = {}): RunView => ({
  defs: graphNodes(cfg, "hunt"), boards: boardNames(cfg), graph: foldEvents(events), run: run(), dead: false, loaded: true, ...over,
});
const row = (v: RunView, name: string) => siteRows(v).find((r) => r.name === name)!;

describe("nothingFound", () => {
  it("does not say every job was known when no site opened", () => {
    const offline = siteRows(view(["linkedin_guest", "remote", "kalibrr", "threads", "boards"].map((id) => state(id as NodeId, "failed"))));
    expect(nothingFound(offline)).toContain("internet");
    expect(nothingFound(siteRows(view([state("kalibrr", "done"), state("remote", "failed")])))).toContain("sudah pernah masuk");
    expect(nothingFound(siteRows(view([state("kalibrr", "stopped")])))).toContain("selesai sebelum");
  });
});

describe("siteRows", () => {
  it("one row per site that is on, boards spelled out, no row for the signed-in fallbacks", () => {
    expect(siteRows(view([])).map((r) => r.name)).toEqual(["LinkedIn", "Remotive", "Remote OK", "Kalibrr", "Threads", "Dealls", "Tech in Asia"]);
    expect(siteRows(view([])).every((r) => r.state === "waiting")).toBe(true);
  });

  it("counts, running and finished sites", () => {
    const v = view([
      state("linkedin_guest", "running"), ev("linkedin_guest", "count", { key: "inserted", n: 36 }), state("linkedin_guest", "done"),
      state("remote", "running"),
    ]);
    expect(siteText(row(v, "LinkedIn"))).toBe("36 loker baru");
    expect(siteText(row(v, "Remote OK"))).toBe("Lagi dicek");
    expect(siteText(row(v, "Kalibrr"))).toBe("Nunggu giliran");
  });

  it("a site that wants a login says so, even when its free search only failed", () => {
    const v = view([state("threads", "failed"), state("threads_login", "running"), ev("threads_login", "login_needed")]);
    expect(row(v, "Threads")).toMatchObject({ state: "login", site: "threads", found: 0 });
    expect(siteText(row(v, "Threads"))).toBe("Situs minta login");
  });

  it("the signed-in search counts on the same row", () => {
    const v = view([
      ev("linkedin_guest", "count", { key: "inserted", n: 4 }), state("linkedin_guest", "rate_limited"),
      ev("linkedin_login", "count", { key: "inserted", n: 6 }), state("linkedin_login", "done"),
    ]);
    expect(row(v, "LinkedIn")).toMatchObject({ state: "done", found: 10 });
  });

  it("boards: found per board, and only the empty one failed on a partial failure", () => {
    const v = view([ev("remote", "sub", { name: "Remote OK", key: "fetched", n: 100 }), ev("remote", "sub", { name: "Remote OK", key: "inserted", n: 2 }), state("remote", "warn")]);
    expect(row(v, "Remote OK")).toMatchObject({ state: "done", found: 2 });
    expect(row(v, "Remotive")).toMatchObject({ state: "failed" });
  });

  it("a dead run never shows a site as running", () => {
    const v = view([state("kalibrr", "running")], { dead: true });
    expect(siteText(row(v, "Kalibrr"))).toBe("Terputus");
    expect(siteRows(v).some((r) => r.state === "running")).toBe(false);
  });

  it("a site that is off now still shows for an old run; a one-site run shows only that site", () => {
    const events = [ev("glints", "count", { key: "inserted", n: 1 }), state("glints", "done")];
    expect(row(view(events, { run: run({ status: "done" }) }), "Glints").found).toBe(1);
    expect(siteRows(view(events, { run: run({ kind: "source" }) })).map((r) => r.name)).toEqual(["Glints"]);
  });
});

describe("runSteps", () => {
  it("counts sites while searching, the rest waits", () => {
    const steps = runSteps(view([state("linkedin_guest", "done"), state("remote", "running")]));
    expect(steps.map((s) => [s.label, s.state, s.text])).toEqual([
      ["Cari loker", "active", "1 dari 7 situs"],
      ["Buang yang nggak cocok", "waiting", "Nunggu"],
      ["Lengkapi isi", "waiting", "Nunggu"],
      ["Nilai pakai AI", "waiting", "Nunggu"],
      ["Pilih terbaik", "waiting", "Nunggu"],
    ]);
  });

  it("a finished hunt: totals per step, and why the AI step was skipped", () => {
    const steps = runSteps(view([
      ev("kalibrr", "count", { key: "inserted", n: 3 }), ev("kalibrr", "count", { key: "filtered", n: 1930, reason: "no keyword in title" }), state("kalibrr", "done"),
      ev("refilter", "count", { key: "filtered", n: 8, reason: "too old" }), state("refilter", "done"),
      ev("enrich", "sub", { name: "ads", key: "updated", n: 13 }), state("enrich", "done"),
      state("rate", "skipped", "Claude CLI is logged out"),
      ev("shortlist", "job", { jobId: 1 }), ev("shortlist", "job", { jobId: 2 }), state("shortlist", "done"),
    ], { run: run({ status: "done" }) }));
    expect(steps.map((s) => s.text)).toEqual(["3 loker baru", "1.938 dibuang", "13 dilengkapi", "Dilewati, AI belum login", "2 terbaik dipilih"]);
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "done", "skipped", "done"]);
  });

  it("progress from the run's own line, and Terputus when the process died there", () => {
    const events = [state("refilter", "running"), ev("refilter", "progress", { text: "Checking postings 626/789" })];
    expect(runSteps(view(events))[1]).toMatchObject({ state: "active", text: "626 dari 789" });
    const dead = runSteps(view(events, { dead: true }));
    expect(dead[1]).toMatchObject({ state: "lost", text: "Terputus" });
    expect(dead.some((s) => s.state === "active" || s.state === "waiting")).toBe(false);
  });

  it("a run cut short while searching gets no check mark for it", () => {
    const events = [state("linkedin_guest", "done"), state("kalibrr", "stopped"), state("refilter", "skipped", "hunt stopped")];
    expect(runSteps(view(events, { run: run({ status: "stopped" }) }))[0].state).toBe("skipped");
    expect(runSteps(view(events, { run: run({ status: "failed" }) }))[0].state).toBe("lost");
    expect(runSteps(view(events, { run: run({ status: "done" }) }))[0].state).toBe("done");
  });

  it("an automatic search says that it makes CVs, how many, and what failed", () => {
    const rated = [ev("rate", "job", { jobId: 1 }), ev("rate", "error", { msg: "overloaded" }), state("rate", "warn"), ev("shortlist", "job", { jobId: 1 }), state("shortlist", "done"), state("tailor_notify", "running")];
    const auto = (events: HuntEvent[], status: HuntRun["status"]) => runSteps(view(events, { run: run({ kind: "pipeline", status }) })).slice(3).map((s) => [s.state, s.text]);
    expect(auto(rated, "running")).toEqual([["done", "1 dinilai, 1 gagal"], ["active", "Lagi bikin CV"]]);
    const made = [...rated, ev("tailor_notify", "job", { jobId: 1 }), ev("tailor_notify", "error", { msg: "timeout" }), state("tailor_notify", "warn")];
    expect(auto(made, "done")[1]).toEqual(["done", "1 terbaik dipilih, 1 CV jadi, 1 gagal"]);
  });

  it("no steps for a run that does one thing", () => {
    expect(runSteps(view([], { run: run({ kind: "refilter" }) }))).toEqual([]);
  });
});

describe("runOutcome and runTitle", () => {
  it("a run whose process died is Terputus, before and after it was closed", () => {
    expect(runOutcome(run(), true)).toBe("lost");
    expect(runOutcome(run({ status: "failed", totals: {} }), false)).toBe("lost");
    expect(runOutcome(run({ status: "failed", totals: { note: "The worker restarted" } }), false)).toBe("lost");
    expect(runOutcome(run({ status: "failed", totals: { error: "boom" } }), false)).toBe("failed");
    expect(runOutcome(run(), false)).toBe("running");
  });
  it("titles say what came out", () => {
    const found = foldEvents([ev("kalibrr", "count", { key: "inserted", n: 125 })]);
    const none = foldEvents([]);
    expect(runTitle(run(), none, false)).toBe("Lagi nyari loker baru");
    expect(runTitle(run({ status: "done" }), found, false)).toBe("Dapat 125 loker baru");
    expect(runTitle(run({ status: "done" }), none, false)).toBe("Nggak ada loker baru");
    expect(runTitle(run(), none, true)).toBe("Pencarian terputus");
    expect(runTitle(run({ kind: "refilter" }), none, true)).toBe("Saring ulang terputus");
    expect(runTitle(run({ status: "stopped" }), found, false)).toBe("Pencarian dihentikan");
    expect(runTitle(run({ kind: "refilter", status: "done" }), foldEvents([ev("refilter", "count", { key: "filtered", n: 8 })]), false)).toBe("8 loker dibuang");
  });
});

describe("small helpers", () => {
  it("dropped counts the sources and the re-check", () => {
    expect(droppedCount(foldEvents([ev("glints", "count", { key: "filtered", n: 5 }), ev("refilter", "count", { key: "filtered", n: 2 }), ev("start", "count", { key: "filtered", n: 9 })]))).toBe(7);
  });
  it("opens on the newest search, not on a later re-check", () => {
    const runs = [run({ id: 12, kind: "refilter" }), run({ id: 11 }), run({ id: 10 })];
    expect(latestSearch(runs)?.id).toBe(11);
    expect(latestSearch([run({ id: 3, kind: "rate" })])?.id).toBe(3);
    expect(latestSearch([])).toBeUndefined();
  });
  it("spells durations", () => {
    expect(spell(20_000)).toBe("kurang dari semenit");
    expect(spell(9 * 60_000)).toBe("9 menit");
    expect(spell(65 * 60_000)).toBe("1 jam 5 menit");
    expect(spell(120 * 60_000)).toBe("2 jam");
  });
  it("usual duration is the middle finished hunt", () => {
    const h = (min: number, over: Partial<HuntRun> = {}) => run({ status: "done", finished_at: new Date(Date.parse("2026-12-21T07:00:00.000Z") + min * 60_000).toISOString(), ...over });
    expect(usualDuration([h(30), h(20), h(25), h(1, { kind: "source" }), h(2, { status: "stopped" })])).toBe(25 * 60_000);
    expect(usualDuration([])).toBeNull();
  });
});
