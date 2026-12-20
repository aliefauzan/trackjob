import { describe, expect, it } from "vitest";
import { foldEvents, isRunDead } from "./state";
import type { EventKind, HuntEvent, NodeId } from "./types";

let seq = 0;
function ev(node: NodeId, kind: EventKind, data: Record<string, unknown> = {}, at = "2026-12-21T10:00:00.000Z"): HuntEvent {
  seq += 1;
  return { id: seq, run_id: 1, node, kind, data, at };
}

describe("foldEvents", () => {
  it("count events add up", () => {
    const events = [
      ev("jobstreet", "count", { key: "seen", n: 3 }),
      ev("jobstreet", "count", { key: "inserted", n: 1 }),
      ev("jobstreet", "count", { key: "known", n: 1 }),
      ev("jobstreet", "count", { key: "duplicates", n: 1 }),
    ];
    expect(foldEvents(events).nodes.jobstreet?.counts).toEqual({ seen: 3, inserted: 1, known: 1, duplicates: 1, filtered: 0, errors: 0 });
  });

  it("filtered reasons tally", () => {
    const events = [
      ev("glints", "count", { key: "filtered", n: 1, reason: "title excluded" }),
      ev("glints", "count", { key: "filtered", n: 1, reason: "title excluded" }),
      ev("glints", "count", { key: "filtered", n: 1, reason: "too old" }),
    ];
    const node = foldEvents(events).nodes.glints;
    expect(node?.reasons).toEqual({ "title excluded": 2, "too old": 1 });
    expect(node?.counts.filtered).toBe(3);
  });

  it("fold in pages equals fold all", () => {
    const kinds: EventKind[] = ["count", "progress", "job", "sub", "error", "state"];
    const nodes: NodeId[] = ["linkedin_guest", "remote", "ats"];
    const events: HuntEvent[] = [];
    for (let i = 0; i < 2500; i++) {
      const kind = kinds[i % kinds.length];
      const data: Record<string, unknown> =
        kind === "count" ? { key: "seen", n: 1, reason: i % 2 ? "x" : undefined }
        : kind === "progress" ? { text: `p${i}` }
        : kind === "job" ? { jobId: i }
        : kind === "sub" ? { name: `s${i % 4}`, key: "seen", n: 1 }
        : kind === "error" ? { msg: `e${i}` }
        : { status: i % 12 === 5 ? "done" : "running" };
      events.push(ev(nodes[i % nodes.length], kind, data));
    }
    const whole = foldEvents(events);
    let paged = foldEvents([]);
    for (let i = 0; i < events.length; i += 1000) paged = foldEvents(events.slice(i, i + 1000), paged);
    expect(paged).toEqual(whole);
    expect(whole.lastId).toBe(events[events.length - 1].id);
  });

  it("state transitions", () => {
    const events = [
      ev("remote", "state", { status: "running" }, "2026-12-21T10:00:00.000Z"),
      ev("remote", "state", { status: "done" }, "2026-12-21T10:01:00.000Z"),
      ev("kalibrr", "rate_limited", {}),
    ];
    const { nodes } = foldEvents(events);
    expect(nodes.remote?.status).toBe("done");
    expect(nodes.remote?.startedAt).toBe("2026-12-21T10:00:00.000Z");
    expect(nodes.remote?.endedAt).toBe("2026-12-21T10:01:00.000Z");
    expect(nodes.kalibrr?.status).toBe("rate_limited");
  });

  it("rate_limited and login_needed end the node (endedAt), keeping its last line", () => {
    const events = [
      ev("linkedin_guest", "state", { status: "running" }, "2026-12-21T10:00:00.000Z"),
      ev("linkedin_guest", "state", { status: "rate_limited", note: "HTTP 429 at Go" }, "2026-12-21T10:02:00.000Z"),
      ev("threads", "state", { status: "running" }, "2026-12-21T10:00:00.000Z"),
      ev("threads", "progress", { text: "Sign in with pnpm signin threads" }),
      ev("threads", "login_needed", {}, "2026-12-21T10:03:00.000Z"),
      ev("linkedin_login", "state", { status: "login_needed" }, "2026-12-21T10:04:00.000Z"),
      ev("linkedin_login", "state", { status: "running" }, "2026-12-21T10:05:00.000Z"),
    ];
    const { nodes } = foldEvents(events);
    expect(nodes.linkedin_guest).toMatchObject({ status: "rate_limited", endedAt: "2026-12-21T10:02:00.000Z", now: "HTTP 429 at Go" });
    expect(nodes.threads).toMatchObject({ status: "login_needed", endedAt: "2026-12-21T10:03:00.000Z", now: "Sign in with pnpm signin threads" });
    // Signing in later restarts the node.
    expect(nodes.linkedin_login).toMatchObject({ status: "running", endedAt: null });
  });

  it("state extra merges into the node's extra", () => {
    const events = [
      ev("linkedin_login", "state", { status: "running", extra: { searchesUsed: 0, maxSearches: 12 } }),
      ev("linkedin_login", "state", { status: "done", extra: { searchesUsed: 3 } }),
    ];
    expect(foldEvents(events).nodes.linkedin_login?.extra).toEqual({ searchesUsed: 3, maxSearches: 12 });
  });
});

describe("isRunDead", () => {
  const now = new Date("2026-12-21T10:20:00.000Z");
  it("is alive 9 minutes after the last event", () => {
    expect(isRunDead("2026-12-21T10:11:00.000Z", now)).toBe(false);
  });
  it("is dead 11 minutes after the last event", () => {
    expect(isRunDead("2026-12-21T10:09:00.000Z", now)).toBe(true);
  });
});
