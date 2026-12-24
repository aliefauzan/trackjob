import { describe, expect, it, vi } from "vitest";
vi.mock("./auth", () => ({ currentOwnerId: async () => "o" }));
vi.mock("./db", () => ({ getDb: () => vi.fn() }));
import { applyRefusal, isApplyLost, isOpen, runStatusForStage } from "./apply-runs";
import type { Stage } from "./types";

const now = new Date("2026-12-24T12:00:00Z");
describe("apply runs", () => {
  it("only a working run without a report for 30 minutes is lost", () => {
    expect(isApplyLost({ status: "working", last_report_at: "2026-12-24T11:29:00Z" }, now)).toBe(true);
    expect(isApplyLost({ status: "working", last_report_at: "2026-12-24T11:31:00Z" }, now)).toBe(false);
    expect(isApplyLost({ status: "ready", last_report_at: "2026-12-20T00:00:00Z" }, now)).toBe(false);
  });
  it("sent, stopped and failed are closed", () => {
    expect((["working", "needs_you", "ready", "sent", "stopped", "failed"] as const).map(isOpen)).toEqual([true, true, true, false, false, false]);
  });
});

describe("rules around a run", () => {
  it("a stage change closes the run: sent when it went out, stopped when called off", () => {
    expect((["ready", "applied", "assessment", "offer", "accepted", "skipped", "withdrawn", "rejected", "shortlisted", "new"] as const).map(runStatusForStage)).toEqual([null, "sent", "sent", "sent", "sent", "stopped", "stopped", "stopped", "stopped", "stopped"]);
  });
  it("a session that is still running cannot reopen what the user stopped", () => {
    const at = (stage: Stage) => ({ id: 7, stage });
    expect(applyRefusal(at("new"), undefined, undefined)).toBeNull();
    expect(applyRefusal(at("ready"), { status: "working" }, "form")).toBeNull();
    expect(applyRefusal(at("ready"), { status: "stopped" }, "form")).toMatch(/was stopped/);
    expect(applyRefusal(at("ready"), { status: "stopped" }, "read")).toBeNull();
    expect(applyRefusal(at("ready"), { status: "failed" }, "form")).toBeNull();
    expect(applyRefusal(at("skipped"), { status: "stopped" }, "read")).toMatch(/called it off/);
    expect(applyRefusal(at("applied"), { status: "sent" }, "audit")).toMatch(/already at "applied"/);
  });
});
