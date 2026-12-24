import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ job: {} as Record<string, unknown> | undefined, changeStage: vi.fn(async () => undefined), updateJob: vi.fn<(id: number, patch: Record<string, unknown>) => Promise<void>>(async () => {}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ getDb: vi.fn(), UPLOAD_DIR: "/tmp", CV_DIR: "/tmp", DATA_DIR: "/tmp", BROWSER_PROFILE_DIR: "/tmp" }));
vi.mock("@/lib/repo", () => ({ getJob: async () => m.job, updateJob: m.updateJob }));
vi.mock("@/lib/settings", () => ({ getConfig: async () => ({}) }));
vi.mock("@/lib/stage-hooks", () => ({ changeStage: m.changeStage }));

const { markApplied } = await import("./actions");
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ cv_doc_url: "", cv_doc_label: "", salary_asked: "", applied_on: "", follow_up_days: "7", ...fields })) f.set(k, v);
  return f;
};
const patch = () => m.updateJob.mock.calls[0][1];

beforeEach(() => {
  vi.clearAllMocks();
  m.job = { id: 7, stage: "ready", notes: null, next_action_note: null, next_action_at: null, cv_doc_url: null, cv_doc_label: null };
});

describe("markApplied", () => {
  it("refuses a page from before the reply came, instead of throwing the job back", async () => {
    m.job!.stage = "interview_hr";
    expect(await markApplied(7, form({}))).toMatchObject({ ok: false, error: expect.stringContaining("Interview HR") });
    expect(m.changeStage).not.toHaveBeenCalled();
  });
  it("refuses a date that is not real or still to come", async () => {
    for (const applied_on of ["2026-02-31", "2099-01-01", "0202-12-24"]) expect(await markApplied(7, form({ applied_on }))).toMatchObject({ ok: false });
    expect(await markApplied(7, form({ cv_doc_url: "https://" }))).toMatchObject({ ok: false });
    expect(m.changeStage).not.toHaveBeenCalled();
  });
  it("another CV does not get the name of the old one back", async () => {
    Object.assign(m.job!, { cv_doc_url: "https://docs.google.com/document/d/x/edit?tab=t.old", cv_doc_label: "CV - Lama" });
    await markApplied(7, form({ cv_doc_url: "https://docs.google.com/document/d/x/edit?tab=t.new" }));
    expect(patch()).toMatchObject({ cv_doc_label: "CV" });
  });
  it("without a reminder an older date goes too", async () => {
    m.job!.next_action_at = "2026-12-20T00:00:00Z";
    await markApplied(7, form({ follow_up_days: "0" }));
    expect(patch()).toMatchObject({ next_action_at: null });
  });
  it("the note about sending it is not the note of the follow-up, and is kept with the salary", async () => {
    Object.assign(m.job!, { next_action_note: "Klik Kirim di LinkedIn", notes: "Salary asked: 10" });
    await markApplied(7, form({ salary_asked: "12" }));
    expect(patch()).toMatchObject({ next_action_note: "Follow-up kalau belum dibalas", notes: "Klik Kirim di LinkedIn\nSalary asked: 12" });
  });
  it("an emptied CV link is not kept", async () => {
    Object.assign(m.job!, { cv_doc_url: "https://docs.google.com/document/d/x/edit?tab=t.1", cv_doc_label: "CV lama" });
    await markApplied(7, form({}));
    expect(patch()).toMatchObject({ cv_doc_url: null, cv_doc_label: null });
  });
});
