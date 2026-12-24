import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { appendEvents, stopReason } = vi.hoisted(() => ({
  appendEvents: vi.fn(async () => {}),
  stopReason: vi.fn<(runId: number, touch?: boolean) => Promise<"user" | "taken_over" | null>>(async () => null),
}));
vi.mock("./store", () => ({ appendEvents, stopReason }));

import { dbReporter, noopReporter, StopRequested } from "./reporter";

beforeEach(() => {
  appendEvents.mockClear();
  stopReason.mockReset();
  stopReason.mockResolvedValue(null);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("noopReporter", () => {
  it("accepts every call and checkStop resolves", async () => {
    const n = noopReporter.node("remote");
    n.state("running");
    n.progress("x");
    n.count("seen", 2, "why");
    n.sub("a", "seen");
    n.job(1);
    n.error("boom");
    await expect(noopReporter.checkStop()).resolves.toBeUndefined();
    await expect(noopReporter.flush()).resolves.toBeUndefined();
    expect(noopReporter.runId).toBeNull();
  });
});

describe("dbReporter", () => {
  it("flush writes buffered events", async () => {
    const r = dbReporter(7);
    r.node("remote").count("seen", 2);
    r.node("remote").state("done", "ok");
    await r.flush();
    expect(appendEvents).toHaveBeenCalledTimes(1);
    const [runId, events] = appendEvents.mock.calls[0] as unknown as [number, { node: string; kind: string; data: Record<string, unknown> }[]];
    expect(runId).toBe(7);
    expect(events.map((e) => [e.node, e.kind])).toEqual([["remote", "count"], ["remote", "state"]]);
    expect(events[0].data).toEqual({ key: "seen", n: 2 });
    expect(events[1].data).toEqual({ status: "done", note: "ok" });
  });

  it("state carries extra only when given", async () => {
    const r = dbReporter(7);
    r.node("linkedin_guest").state("done", undefined, { requests: 4, rateLimitedAt: null });
    await r.flush();
    const [, events] = appendEvents.mock.calls[0] as unknown as [number, { data: Record<string, unknown> }[]];
    expect(events[0].data).toEqual({ status: "done", extra: { requests: 4, rateLimitedAt: null } });
  });

  it("checkStop rejects with StopRequested when stop was requested", async () => {
    stopReason.mockResolvedValue("user");
    const r = dbReporter(7);
    const err = await r.checkStop().catch((e) => e);
    expect(err).toBeInstanceOf(StopRequested);
    expect(err.reason).toBe("user");
  });

  it("a stop reaches every worker that asks at the same moment", async () => {
    stopReason.mockResolvedValue("user");
    const r = dbReporter(7);
    const asked = await Promise.allSettled([r.checkStop(), r.checkStop(), r.checkStop()]);
    expect(asked.map((a) => a.status)).toEqual(["rejected", "rejected", "rejected"]);
    expect(stopReason).toHaveBeenCalledTimes(1);
  });

  it("checkStop tells a takeover from a user stop", async () => {
    stopReason.mockResolvedValue("taken_over");
    const err = await dbReporter(7).checkStop().catch((e) => e);
    expect(err).toBeInstanceOf(StopRequested);
    expect(err.reason).toBe("taken_over");
    expect(err.message).toBe("Another run took over (no signal for 10 minutes)");
  });

  it("checkStop keeps the run alive at most once a minute", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T10:00:00Z"));
    const r = dbReporter(7);
    const touches = () => stopReason.mock.calls.map((c) => c[1]);
    await r.checkStop(); // first check marks the run alive
    vi.advanceTimersByTime(500);
    await r.checkStop(); // throttled: no read at all
    vi.advanceTimersByTime(1000);
    await r.checkStop(); // read, no touch
    vi.advanceTimersByTime(30_000);
    await r.checkStop(); // read, no touch
    vi.advanceTimersByTime(30_000);
    await r.checkStop(); // a minute since the last touch: touch
    expect(touches()).toEqual([true, false, false, true]);
    expect(stopReason.mock.calls.every((c) => c[0] === 7)).toBe(true);
  });
});
