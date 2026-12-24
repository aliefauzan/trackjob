import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  acquireRun: vi.fn(),
  finishRun: vi.fn(async () => {}),
  appendEvents: vi.fn(async () => {}),
  isStopRequested: vi.fn(async () => false),
  requestStop: vi.fn(async () => {}),
  stopReason: vi.fn(async () => null),
}));
vi.mock("./store", async () => {
  const actual = await vi.importActual<typeof import("./store")>("./store");
  return { RunBusyError: actual.RunBusyError, acquireRun: m.acquireRun, finishRun: m.finishRun, appendEvents: m.appendEvents, isStopRequested: m.isStopRequested, requestStop: m.requestStop, stopReason: m.stopReason };
});
vi.mock("../auth", () => ({ currentOwnerId: async () => "owner-1", runAsOwner: (_id: string, fn: () => unknown) => fn() }));
vi.mock("../db", () => ({ getDb: vi.fn() }));

import { busyMessage, runIdFromEnv, stopSignalHandler, trackStates, withRun } from "./lifecycle";
import { noopReporter, StopRequested, type Reporter } from "./reporter";
import type { HuntRun } from "./types";

const run = (id: number, startedAt = "2026-12-21T14:02:00"): HuntRun => ({
  id, kind: "hunt", origin: "button", task_id: null, params: {}, status: "running",
  started_at: new Date(startedAt).toISOString(), finished_at: null, last_event_at: new Date().toISOString(), stop_requested: false, totals: {},
});

type Event = { node: string; kind: string; data: Record<string, unknown> };
const written = () => (m.appendEvents.mock.calls as unknown as [number, Event[]][]).flatMap(([, events]) => events);

beforeEach(() => {
  vi.clearAllMocks();
  m.acquireRun.mockResolvedValue(run(9));
  m.isStopRequested.mockResolvedValue(false);
});

describe("busyMessage", () => {
  it("names the run, its start time and where it came from", () => {
    expect(busyMessage(run(12))).toBe("Another hunt is running (run #12, started 14:02 from the button). Not starting.");
  });
});

describe("runIdFromEnv", () => {
  it("reads HUNT_RUN_ID", () => {
    expect(runIdFromEnv({})).toBeNull();
    expect(runIdFromEnv({ HUNT_RUN_ID: "33" })).toBe(33);
    expect(runIdFromEnv({ HUNT_RUN_ID: "x" })).toBeNull();
  });
});

describe("trackStates", () => {
  it("remembers each node's last state and closes open ones", () => {
    const seen: string[] = [];
    const inner: Reporter = { ...noopReporter, node: (id) => ({ ...noopReporter.node(id), state: (s) => seen.push(`${id}:${s}`) }) };
    const t = trackStates(inner);
    t.node("kalibrr").state("running");
    t.node("glints").state("running");
    t.node("glints").state("done");
    t.closeOpen("stopped");
    expect(t.statuses.get("kalibrr")).toBe("stopped");
    expect(seen).toEqual(["kalibrr:running", "glints:running", "glints:done", "kalibrr:stopped"]);
  });
});

describe("withRun", () => {
  it("acquires, flushes and finishes the run as done", async () => {
    const out = await withRun({ kind: "scrape", origin: "terminal", params: { a: 1 } }, async (r) => {
      r.node("kalibrr").state("running");
      r.node("kalibrr").state("done");
      return { inserted: 3 };
    });
    expect(m.acquireRun).toHaveBeenCalledWith("scrape", "terminal", { a: 1 }, undefined);
    expect(out).toEqual({ runId: 9, status: "done", result: { inserted: 3 } });
    expect(written().map((e) => e.data.status)).toEqual(["running", "done"]);
    expect(m.finishRun).toHaveBeenCalledWith(9, "done", { inserted: 3 });
    expect(m.appendEvents.mock.invocationCallOrder[0]).toBeLessThan(m.finishRun.mock.invocationCallOrder[0]);
  });

  it("on stop closes running nodes as stopped, finishes stopped and prints the STOPPED line", async () => {
    const lines: string[] = [];
    const out = await withRun({ kind: "refilter", origin: "button", taskId: 4 }, async (r) => {
      r.node("refilter").state("running");
      throw new StopRequested();
    }, (l) => lines.push(l));
    expect(m.acquireRun).toHaveBeenCalledWith("refilter", "button", {}, 4);
    expect(out.status).toBe("stopped");
    expect(written().filter((e) => e.kind === "state").map((e) => e.data.status)).toEqual(["running", "stopped"]);
    expect(m.finishRun).toHaveBeenCalledWith(9, "stopped", {});
    expect(lines).toEqual(["STOPPED 9 by user from the Hunt page"]);
  });

  it("taken over: keeps the failed status the newer run set and prints the takeover line, not the user line", async () => {
    const lines: string[] = [];
    const out = await withRun({ kind: "scrape", origin: "terminal" }, async (r) => {
      r.node("kalibrr").state("running");
      throw new StopRequested("taken_over");
    }, (l) => lines.push(l));
    expect(out.status).toBe("stopped");
    expect(m.finishRun).not.toHaveBeenCalled();
    expect(written().filter((e) => e.kind === "state").map((e) => [e.data.status, e.data.note])).toEqual([["running", undefined], ["stopped", "another run took over"]]);
    expect(lines).toEqual(["STOPPED 9: another run took over (no signal for 10 minutes)"]);
  });

  it("on failure closes running nodes as failed, finishes failed and rethrows", async () => {
    await expect(withRun({ kind: "enrich", origin: "terminal" }, async (r) => {
      r.node("enrich").state("running");
      throw new Error("boom");
    })).rejects.toThrow("boom");
    expect(written().filter((e) => e.kind === "state").map((e) => e.data.status)).toEqual(["running", "failed"]);
    expect(m.finishRun).toHaveBeenCalledWith(9, "failed", { error: "boom" });
  });

  it("on failure sets the steps that never ran to skipped", async () => {
    await expect(withRun({ kind: "pipeline", origin: "schedule", steps: ["expire", "rate"] }, async (r) => {
      r.node("expire").state("done");
      throw new Error("boom");
    })).rejects.toThrow("boom");
    expect(written().filter((e) => e.kind === "state").map((e) => [e.node, e.data.status])).toEqual([["expire", "done"], ["rate", "skipped"]]);
  });

  it("attached to a parent run it neither acquires nor finishes", async () => {
    const out = await withRun({ kind: "scrape", origin: "terminal", attachTo: 33 }, async (r) => {
      r.node("kalibrr").state("done");
      return 1;
    });
    expect(out).toEqual({ runId: 33, status: "done", result: 1 });
    expect(m.acquireRun).not.toHaveBeenCalled();
    expect(m.finishRun).not.toHaveBeenCalled();
    expect(m.appendEvents).toHaveBeenCalledWith(33, expect.any(Array));
  });

  it("closes a terminal run when its window is closed", async () => {
    const exit = vi.spyOn(process, "exit").mockImplementation((() => {}) as never);
    const before = process.listenerCount("SIGHUP");
    let end = () => {};
    const done = withRun({ kind: "scrape", origin: "terminal" }, () => new Promise<void>((r) => (end = r)));
    await vi.waitFor(() => expect(process.listenerCount("SIGHUP")).toBe(before + 1));
    process.emit("SIGHUP");
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(129));
    expect(m.finishRun).toHaveBeenCalledWith(9, "stopped", { note: "quit from the terminal" });
    end();
    await done;
    expect(process.listenerCount("SIGHUP")).toBe(before);
    exit.mockRestore();
  });

  it("passes RunBusyError through", async () => {
    const { RunBusyError } = await import("./store");
    m.acquireRun.mockRejectedValueOnce(new RunBusyError(run(12)));
    await expect(withRun({ kind: "scrape", origin: "terminal" }, async () => 1)).rejects.toBeInstanceOf(RunBusyError);
  });
});

describe("stopSignalHandler", () => {
  const deps = (over: Partial<Parameters<typeof stopSignalHandler>[0]> = {}) => {
    const calls: string[] = [];
    const d = {
      requestStop: vi.fn(async () => void calls.push("requestStop")),
      flush: vi.fn(async () => void calls.push("flush")),
      finishStopped: vi.fn(async () => void calls.push("finishStopped")),
      log: vi.fn(),
      exit: vi.fn((code: number) => void calls.push(`exit ${code}`)),
      ...over,
    };
    return { d, calls };
  };

  it("first Ctrl-C asks for a stop and keeps running", async () => {
    const { d, calls } = deps();
    await stopSignalHandler(d)("SIGINT");
    expect(calls).toEqual(["requestStop"]);
    expect(d.log).toHaveBeenCalledWith("\nStopping after the current step… (Ctrl-C again to quit now)");
  });

  it("second Ctrl-C flushes, closes the run as stopped, then exits 130", async () => {
    const { d, calls } = deps();
    const on = stopSignalHandler(d);
    await on("SIGINT");
    await on("SIGINT");
    expect(calls).toEqual(["requestStop", "flush", "finishStopped", "exit 130"]);
  });

  it("SIGTERM closes the run at once and exits 143", async () => {
    const { d, calls } = deps();
    await stopSignalHandler(d)("SIGTERM");
    expect(calls).toEqual(["flush", "finishStopped", "exit 143"]);
    expect(d.requestStop).not.toHaveBeenCalled();
  });

  it("exits after the timeout when the database does not answer", async () => {
    vi.useFakeTimers();
    try {
      const { d } = deps({ finishStopped: vi.fn(() => new Promise<void>(() => {})) });
      const done = stopSignalHandler({ ...d, timeoutMs: 2000 })("SIGTERM");
      await vi.advanceTimersByTimeAsync(1999);
      expect(d.exit).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(d.exit).toHaveBeenCalledWith(143);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a failing stop request quits, still closing the run", async () => {
    const { d, calls } = deps({ requestStop: vi.fn(async () => { throw new Error("db down"); }) });
    await stopSignalHandler(d)("SIGINT");
    expect(calls).toEqual(["flush", "finishStopped", "exit 130"]);
  });
});
