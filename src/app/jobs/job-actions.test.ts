import { beforeEach, describe, expect, it, vi } from "vitest";

const repo = vi.hoisted(() => ({ getJob: vi.fn(), updateJob: vi.fn(), addEvent: vi.fn(), insertJob: vi.fn(), enqueueTask: vi.fn() }));
const hooks = vi.hoisted(() => ({ changeStage: vi.fn(), markSent: vi.fn() }));
vi.mock("@/lib/repo", () => repo);
vi.mock("@/lib/stage-hooks", () => hooks);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/settings", () => ({ getProfile: async () => ({ cv: {} }), getConfig: async () => ({}), safeJson: JSON.parse }));

import { addManualJob, runTask, setCvDoc, updateJobDetails } from "@/app/actions";

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};

beforeEach(() => {
  vi.clearAllMocks();
  repo.getJob.mockResolvedValue({ id: 7, interview_at: null });
  repo.insertJob.mockResolvedValue(9);
});

describe("updateJobDetails", () => {
  it("saves the turn and the task, and notes a new interview date once", async () => {
    const at = "2026-12-28T03:00:00.000Z";
    expect(await updateJobDetails(7, form({ waiting_on: "me", todo: "Ikut tes", interview_at: at }))).toEqual({ ok: true });
    expect(repo.updateJob).toHaveBeenCalledWith(7, { waiting_on: "me", todo: "Ikut tes", interview_at: at });
    expect(repo.addEvent).toHaveBeenCalledTimes(1);

    repo.getJob.mockResolvedValue({ id: 7, interview_at: at });
    await updateJobDetails(7, form({ interview_at: at }));
    expect(repo.addEvent).toHaveBeenCalledTimes(1);
  });

  it("writes nothing when a field is wrong", async () => {
    expect(await updateJobDetails(7, form({ notes: "ok", todo: "x".repeat(61) }))).toMatchObject({ ok: false });
    expect(repo.updateJob).not.toHaveBeenCalled();
  });
});

describe("setCvDoc", () => {
  it("keeps the name of a CV that has no link, and clears both when the link is taken out", async () => {
    await setCvDoc(7, form({ cv_doc_url: "", cv_doc_label: "CV - Contoh" }));
    expect(repo.updateJob).toHaveBeenLastCalledWith(7, { cv_doc_url: null, cv_doc_label: "CV - Contoh" });
    repo.getJob.mockResolvedValue({ id: 7, cv_doc_url: "https://docs.google.com/document/d/x/edit" });
    await setCvDoc(7, form({ cv_doc_url: "", cv_doc_label: "CV - Contoh" }));
    expect(repo.updateJob).toHaveBeenLastCalledWith(7, { cv_doc_url: null, cv_doc_label: null });
  });

  it("renames a CV whose Drive link stays the same", async () => {
    const url = "https://drive.google.com/file/d/x/view";
    repo.getJob.mockResolvedValue({ id: 7, cv_doc_url: url });
    expect(await setCvDoc(7, form({ cv_doc_url: url, cv_doc_label: "CV - Baru" }))).toEqual({ ok: true });
    expect(repo.updateJob).toHaveBeenLastCalledWith(7, { cv_doc_url: url, cv_doc_label: "CV - Baru" });
    expect(await setCvDoc(7, form({ cv_doc_url: "https://example.com/cv", cv_doc_label: "" }))).toMatchObject({ ok: false });
  });
});

describe("runTask", () => {
  it("does not let a page name a file for the worker to open", async () => {
    expect(await runTask("parse_cv", { pdfPath: "/etc/private.pdf" })).toMatchObject({ ok: false });
    expect(repo.enqueueTask).not.toHaveBeenCalled();
  });
});

describe("addManualJob", () => {
  it("returns a message instead of throwing", async () => {
    expect(await addManualJob(form({ title: "Backend Engineer" }))).toMatchObject({ ok: false });
    expect(await addManualJob(form({ title: "A", company: "B", url: "javascript:1" }))).toMatchObject({ ok: false });
    expect(await addManualJob(form({ title: "A", company: "B", stage: "nope" }))).toMatchObject({ ok: false });
    expect(repo.insertJob).not.toHaveBeenCalled();
  });

  it("queues a rating only when asked", async () => {
    await addManualJob(form({ title: "A", company: "B" }));
    expect(repo.enqueueTask).not.toHaveBeenCalled();
    await addManualJob(form({ title: "A", company: "B", score: "on" }));
    expect(repo.enqueueTask).toHaveBeenCalledWith("score", { jobIds: [9] });
    expect(hooks.changeStage).not.toHaveBeenCalled();
  });

  it("an application you already sent gets its date and follow-up, like on every other way in", async () => {
    await addManualJob(form({ title: "A", company: "B", stage: "applied" }));
    expect(repo.insertJob.mock.calls[0][0]).not.toHaveProperty("stage");
    expect(hooks.markSent).toHaveBeenCalledWith(9);
    await addManualJob(form({ title: "A", company: "B", stage: "interview_hr" }));
    expect(hooks.changeStage).toHaveBeenCalledWith(9, "interview_hr");
  });
});
