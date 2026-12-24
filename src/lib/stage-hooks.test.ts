import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ closeApplyRun: vi.fn(async () => {}), reopenSentRun: vi.fn(async () => {}), setStage: vi.fn(async () => undefined), updateJob: vi.fn(async () => {}), enqueueTask: vi.fn(async () => 1), job: undefined as object | undefined }));
vi.mock("./auth", () => ({ currentOwnerId: async () => "o" }));
vi.mock("./db", () => ({ getDb: () => vi.fn() }));
vi.mock("./settings", () => ({ getConfig: async () => ({ autoPrepOnInterview: true }) }));
vi.mock("./repo", () => ({ getJob: async () => m.job, setStage: m.setStage, updateJob: m.updateJob, enqueueTask: m.enqueueTask }));
vi.mock("./apply-runs", async () => ({ ...(await vi.importActual<object>("./apply-runs")), closeApplyRun: m.closeApplyRun, reopenSentRun: m.reopenSentRun }));

const { changeStage } = await import("./stage-hooks");
beforeEach(() => {
  vi.clearAllMocks();
  m.job = { id: 1, stage: "ready", applied_at: null };
});

it("closes the open run when the job leaves Siap dikirim", async () => {
  await changeStage(1, "applied");
  await changeStage(2, "skipped");
  await changeStage(3, "ready");
  expect(m.closeApplyRun.mock.calls).toEqual([[1, "sent"], [2, "stopped"]]);
});

it("still queues interview prep, not for a test", async () => {
  await changeStage(1, "interview_hr");
  await changeStage(1, "assessment");
  expect(m.enqueueTask.mock.calls).toEqual([["prep", { jobId: 1, stage: "interview_hr" }]]);
});

it("undoes a wrong \"sent\": no date, no follow-up, and the filled-in form is back", async () => {
  m.job = { id: 1, stage: "applied", applied_at: "2026-12-14T04:00:00Z", next_action_note: null };
  await changeStage(1, "ready");
  expect(m.setStage).toHaveBeenCalledWith(1, "ready", expect.stringMatching(/Batal terkirim.*2026/));
  expect(m.updateJob).toHaveBeenCalledWith(1, expect.objectContaining({ applied_at: null, next_action_at: null }));
  expect(m.reopenSentRun).toHaveBeenCalledWith(1);
});

it("does nothing for a deleted job, and no second prep when the stage stays the same", async () => {
  m.job = undefined;
  await changeStage(1, "interview_hr");
  expect(m.setStage).not.toHaveBeenCalled();
  m.job = { id: 1, stage: "interview_hr" };
  await changeStage(1, "interview_hr");
  expect(m.enqueueTask).not.toHaveBeenCalled();
});
