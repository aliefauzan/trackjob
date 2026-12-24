import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ closeApplyRun: vi.fn(async () => {}), reopenSentRun: vi.fn(async () => {}), setStage: vi.fn(async () => undefined), updateJob: vi.fn(async () => {}), cancelQueuedForJob: vi.fn(async () => {}), enqueueTask: vi.fn(async () => 1), job: undefined as object | undefined, waiting: [] as object[], cv: {} as object | null }));
vi.mock("./auth", () => ({ currentOwnerId: async () => "o" }));
vi.mock("./db", () => ({ getDb: () => vi.fn() }));
vi.mock("./settings", () => ({ getProfile: async () => ({ cv: m.cv }), getConfig: async () => ({ autoPrepOnInterview: true, followUpAfterDays: 7, shortlistMinScore: 60 }) }));
vi.mock("./repo", () => ({ getJob: async () => m.job, setStage: m.setStage, updateJob: m.updateJob, enqueueTask: m.enqueueTask, cancelQueuedForJob: m.cancelQueuedForJob, waitingVacancies: async () => m.waiting }));
vi.mock("./apply-runs", async () => ({ ...(await vi.importActual<object>("./apply-runs")), closeApplyRun: m.closeApplyRun, reopenSentRun: m.reopenSentRun }));

const { changeStage, markSent, skipVacancy } = await import("./stage-hooks");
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

it("queues no interview prep without a CV: it could only fail", async () => {
  m.cv = null;
  await changeStage(1, "interview_hr");
  m.cv = {};
  expect(m.enqueueTask).not.toHaveBeenCalled();
});

it("undoes a wrong \"sent\": no date, no follow-up, and the filled-in form is back", async () => {
  m.job = { id: 1, stage: "applied", applied_at: "2026-12-14T04:00:00Z", next_action_note: null };
  await changeStage(1, "ready");
  expect(m.setStage).toHaveBeenCalledWith(1, "ready", expect.stringMatching(/Batal terkirim.*2026/));
  expect(m.updateJob).toHaveBeenCalledWith(1, expect.objectContaining({ applied_at: null, next_action_at: null }));
  expect(m.reopenSentRun).toHaveBeenCalledWith(1);
});

it("keeps what the undo takes off on the timeline, also next to a note", async () => {
  m.job = { id: 1, stage: "interview_hr", applied_at: "2026-12-14T04:00:00Z", interview_at: "2026-12-29T04:00:00Z", todo: "Baca materi", next_action_note: null };
  await changeStage(1, "ready", "Salah geser");
  expect(m.setStage).toHaveBeenCalledWith(1, "ready", expect.stringMatching(/^Salah geser\. Batal terkirim.*14 Des 2026, interview 29 Des 2026.*Baca materi$/));
});

it("keeps the task and the last day of a test on the timeline when the job goes on, and no plain follow-up", async () => {
  m.job = { id: 1, stage: "assessment", applied_at: "2026-12-14T04:00:00Z", todo: "Kerjain tes", next_action_at: "2027-01-08T04:00:00Z", next_action_note: null };
  await changeStage(1, "offer");
  expect(m.setStage).toHaveBeenLastCalledWith(1, "offer", "Tadinya dicatat langkah: Kerjain tes, tanggal 8 Jan 2027");
  m.job = { id: 1, stage: "applied", applied_at: "2026-12-14T04:00:00Z", next_action_at: "2027-01-08T04:00:00Z", next_action_note: "Follow-up kalau belum dibalas" };
  await changeStage(1, "assessment");
  expect(m.setStage).toHaveBeenLastCalledWith(1, "assessment", undefined);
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
  expect(m.updateJob).toHaveBeenLastCalledWith(1, { next_action_at: expect.not.stringContaining("2026-12-01"), next_action_note: "Follow-up kalau belum dibalas" });
  // Back from a test by mistake: the date of the test went with it, so the follow-up is counted again.
  m.updateJob.mockClear();
  m.job = { id: 1, stage: "assessment", applied_at: "2026-12-14T04:00:00Z", todo: "Ikut tes", next_action_at: "2026-12-20T02:00:00Z" };
  await markSent(1);
  expect(m.updateJob).toHaveBeenLastCalledWith(1, { next_action_at: expect.any(String), next_action_note: "Follow-up kalau belum dibalas" });
  // Skipped by mistake after it was sent: the follow-up it has is the right one.
  m.updateJob.mockClear();
  m.job = { id: 1, stage: "skipped", applied_at: "2026-12-14T04:00:00Z", next_action_at: "2027-01-04T02:00:00Z" };
  await markSent(1);
  expect(m.updateJob).not.toHaveBeenCalled();
});

it("drops waiting AI work when the application is over, and only then", async () => {
  await changeStage(1, "rejected");
  await changeStage(1, "accepted");
  expect(m.cancelQueuedForJob).toHaveBeenCalledTimes(2);
  m.cancelQueuedForJob.mockClear();
  await changeStage(1, "interview_hr");
  expect(m.cancelQueuedForJob).not.toHaveBeenCalled();
});

it("skipping a vacancy from two sites also skips its copy, also when it was in Siap dikirim already", async () => {
  const row = (id: number, source: string, company = "Acme") => ({ id, source, company, title: "Dev", location: "Jakarta", score: 80, starred: 0, text_length: 900 });
  m.waiting = [row(2, "kalibrr"), row(3, "kalibrr", "Other")];
  m.job = { ...row(1, "linkedin"), stage: "ready", applied_at: null };
  expect(await skipVacancy(1, "Nggak jadi dilamar")).toEqual([2]);
  expect(m.setStage.mock.calls.map((c: unknown[]) => c.slice(0, 2))).toEqual([[1, "skipped"], [2, "skipped"]]);
  // From the list: the row that is skipped is the one that hides the other.
  m.setStage.mockClear();
  m.waiting = [row(1, "kalibrr"), row(2, "linkedin")];
  m.job = { ...row(1, "kalibrr"), description_text: "x".repeat(900), stage: "new", applied_at: null };
  expect(await skipVacancy(1)).toEqual([2]);
});
