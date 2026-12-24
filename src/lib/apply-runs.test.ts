import { describe, expect, it, vi } from "vitest";
vi.mock("./auth", () => ({ currentOwnerId: async () => "o" }));
vi.mock("./db", () => ({ getDb: () => vi.fn() }));
import { isApplyLost, isOpen } from "./apply-runs";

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
