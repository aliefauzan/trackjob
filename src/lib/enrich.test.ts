import { beforeEach, describe, expect, it, vi } from "vitest";
import { StopRequested, type Reporter } from "./hunt/reporter";

const h = vi.hoisted(() => ({
  jobs: [] as Record<string, unknown>[],
  fetchDetail: vi.fn(),
  updateJob: vi.fn(async () => {}),
  changeStage: vi.fn(async () => {}),
  stageNow: "new",
}));

vi.mock("./db", () => ({ getDb: () => ({}) }));
vi.mock("./repo", () => ({ listJobs: async () => h.jobs, updateJob: h.updateJob, getJob: async (id: number) => ({ id, stage: h.stageNow }) }));
vi.mock("./stage-hooks", () => ({ changeStage: h.changeStage }));
vi.mock("./scraper/linkedin", () => ({
  fetchDetail: h.fetchDetail,
  politeDelay: async () => {},
  RateLimitedError: class RateLimitedError extends Error {},
}));

import { enrichLinkedin } from "./enrich";

const job = (id: number) => ({ id, source: "linkedin", external_id: String(id), company: "c", title: "t", description_text: null, posted_at: null, apply_type: "unknown" });
const mkReporter = (checkStop: () => Promise<void> = async () => {}) => {
  const node = { state: vi.fn(), progress: vi.fn(), count: vi.fn(), sub: vi.fn(), job: vi.fn(), error: vi.fn() };
  const reporter: Reporter = { runId: 1, node: () => node, checkStop, flush: async () => {} };
  return { node, reporter };
};

beforeEach(() => {
  h.updateJob.mockClear();
  h.changeStage.mockClear();
  h.stageNow = "new";
  h.fetchDetail.mockReset();
  h.jobs = [job(1), job(2), job(3)];
});

describe("enrichLinkedin", () => {
  it("updates, closes and counts missing postings; prints the same lines", async () => {
    h.fetchDetail.mockImplementation(async (id: string) => (id === "1" ? { closed: false, applyType: "unknown" } : id === "2" ? { closed: true, applyType: "unknown" } : null));
    const lines: string[] = [];
    const { node, reporter } = mkReporter();
    const res = await enrichLinkedin({ all: false }, (m) => lines.push(m), reporter);
    expect(res).toEqual({ attempted: 3, updated: 2, closed: 1, missing: 1, rateLimited: false });
    expect(lines).toEqual([
      "3 LinkedIn job(s) to check.",
      "  ✓ c · t: no date",
      "  ✓ c · t: no date · CLOSED",
      "  - c · t: posting not found",
      "Done. Updated 2, closed 1, not found 1.",
    ]);
    expect(h.changeStage).toHaveBeenCalledWith(2, "skipped", expect.any(String));
    expect(node.sub).toHaveBeenCalledWith("linkedin", "closed");
    expect(node.state).toHaveBeenLastCalledWith("done", undefined, expect.any(Object));
  });

  it("keeps the stage of a job that was sent during the check", async () => {
    h.stageNow = "applied";
    h.jobs = [job(2)];
    h.fetchDetail.mockResolvedValue({ closed: true, applyType: "unknown" });
    await enrichLinkedin({ all: false }, () => {}, mkReporter().reporter);
    expect(h.changeStage).not.toHaveBeenCalled();
    expect(h.updateJob).not.toHaveBeenCalledWith(2, expect.objectContaining({ filter_reason: expect.anything() }));
  });

  it("lets StopRequested propagate and sets no final state", async () => {
    const { node, reporter } = mkReporter(async () => {
      throw new StopRequested();
    });
    await expect(enrichLinkedin({ all: true }, () => {}, reporter)).rejects.toBeInstanceOf(StopRequested);
    expect(node.state).toHaveBeenCalledTimes(1);
    expect(h.fetchDetail).not.toHaveBeenCalled();
  });
});
