import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ closeApplyRun: vi.fn(async () => {}), reopenSentRun: vi.fn(async () => {}), setStage: vi.fn(async () => undefined), updateJob: vi.fn(async () => {}), cancelQueuedForJob: vi.fn(async () => {}), enqueueTask: vi.fn(async () => 1), job: undefined as object | undefined }));
vi.mock("./auth", () => ({ currentOwnerId: async () => "o" }));
vi.mock("./db", () => ({ getDb: () => vi.fn() }));
vi.mock("./settings", () => ({ getConfig: async () => ({ autoPrepOnInterview: true, followUpAfterDays: 7 }) }));
vi.mock("./repo", () => ({ getJob: async () => m.job, setStage: m.setStage, updateJob: m.updateJob, enqueueTask: m.enqueueTask, cancelQueuedForJob: m.cancelQueuedForJob }));
vi.mock("./apply-runs", async () => ({ ...(await vi.importActual<object>("./apply-runs")), closeApplyRun: m.closeApplyRun, reopenSentRun: m.reopenSentRun }));

const { changeStage, markSent } = await import("./stage-hooks");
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

it("brings the filled-in form back when the undo starts from a later stage", async () => {
  m.job = { id: 1, stage: "interview_hr", applied_at: "2026-12-14T04:00:00Z", next_action_note: null };
  await changeStage(1, "ready");
  expect(m.reopenSentRun).toHaveBeenCalledWith(1);
});

it("an application marked as sent outside the dialog gets a follow-up too, but keeps one that is there", async () => {
  await markSent(1, "Ditandai dari terminal");
  expect(m.setStage).toHaveBeenCalledWith(1, "applied", "Ditandai dari terminal");
  expect(m.updateJob).toHaveBeenCalledWith(1, { next_action_at: expect.any(String), next_action_note: "Follow-up kalau belum dibalas" });
  m.updateJob.mockClear();
  m.job = { id: 1, stage: "applied", next_action_at: "2027-01-04T02:00:00Z" };
  await markSent(1, "x");
  expect(m.updateJob).not.toHaveBeenCalled();
  m.job = { id: 1, stage: "ready", applied_at: null, next_action_note: "Klik Kirim di LinkedIn" };
  await markSent(1, "x");
  expect(m.updateJob).toHaveBeenLastCalledWith(1, { next_action_at: expect.any(String), next_action_note: "Follow-up kalau belum dibalas" });
  m.updateJob.mockClear();
  // This one said when to send it: as a follow-up it was late the moment you sent.
  m.job = { id: 1, stage: "ready", applied_at: null, next_action_at: "2026-12-01T02:00:00Z" };
  await markSent(1, "x");
  expect(m.updateJob.mock.calls).toHaveLength(1);
});

it("drops waiting AI work when the application is over, and only then", async () => {
  await changeStage(1, "rejected");
  expect(m.cancelQueuedForJob).toHaveBeenCalledWith(1);
  m.cancelQueuedForJob.mockClear();
  await changeStage(1, "interview_hr");
  expect(m.cancelQueuedForJob).not.toHaveBeenCalled();
});
