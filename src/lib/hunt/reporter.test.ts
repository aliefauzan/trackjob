import { beforeEach, describe, expect, it, vi } from "vitest";

const { appendEvents, isStopRequested } = vi.hoisted(() => ({
  appendEvents: vi.fn(async () => {}),
  isStopRequested: vi.fn(async () => false),
}));
vi.mock("./store", () => ({ appendEvents, isStopRequested }));

import { dbReporter, noopReporter, StopRequested } from "./reporter";

beforeEach(() => {
  appendEvents.mockClear();
  isStopRequested.mockReset();
  isStopRequested.mockResolvedValue(false);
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
    isStopRequested.mockResolvedValue(true);
    const r = dbReporter(7);
    await expect(r.checkStop()).rejects.toBeInstanceOf(StopRequested);
  });
});
