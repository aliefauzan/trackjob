import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ closeApplyRun: vi.fn(async () => {}), setStage: vi.fn(async (): Promise<object | undefined> => ({ id: 1 })), enqueueTask: vi.fn(async () => 1) }));
vi.mock("./auth", () => ({ currentOwnerId: async () => "o" }));
vi.mock("./db", () => ({ getDb: () => vi.fn() }));
vi.mock("./settings", () => ({ getConfig: async () => ({ autoPrepOnInterview: true }) }));
vi.mock("./repo", () => ({ setStage: m.setStage, enqueueTask: m.enqueueTask }));
vi.mock("./apply-runs", async () => ({ ...(await vi.importActual<object>("./apply-runs")), closeApplyRun: m.closeApplyRun }));

const { changeStage } = await import("./stage-hooks");
beforeEach(() => vi.clearAllMocks());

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

it("queues nothing for a job that was deleted meanwhile", async () => {
  m.setStage.mockResolvedValueOnce(undefined);
  await changeStage(1, "interview_hr");
  expect(m.enqueueTask).not.toHaveBeenCalled();
});
