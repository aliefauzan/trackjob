import { describe, expect, it, vi } from "vitest";
vi.mock("./auth", () => ({ currentOwnerId: async () => "o" }));
vi.mock("./db", () => ({ getDb: () => vi.fn() }));
import { applyRefusal, cvLabelFor, FOLLOW_UP_NOTE, isApplyLost, isOpen, jobNumber, movedFollowUp, nextRun, runStatusForStage, salaryAnswer, sentOnDay, stagePatch, withSalary } from "./apply-runs";
import { addWorkingDays } from "./working-days";
import type { ApplyRun, ApplyStatus, Stage } from "./types";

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
    const run = (status: ApplyStatus) => ({ status, assistant: "claude" as const, last_report_at: "2026-12-24T11:59:00Z" });
    expect(applyRefusal(at("new"), undefined, {})).toBeNull();
    expect(applyRefusal(at("ready"), run("working"), { step: "form" })).toBeNull();
    expect(applyRefusal(at("ready"), run("stopped"), { step: "form" })).toMatch(/was stopped/);
    // "tj apply 7 --status needs_you --needs …" has no step.
    expect(applyRefusal(at("ready"), run("stopped"), { assistant: "claude" })).toMatch(/was stopped/);
    expect(applyRefusal(at("ready"), run("stopped"), { step: "read" })).toBeNull();
    expect(applyRefusal(at("ready"), run("failed"), { step: "form" })).toBeNull();
    expect(applyRefusal(at("skipped"), run("stopped"), { step: "read" })).toMatch(/called it off/);
    expect(applyRefusal(at("applied"), run("sent"), { step: "audit" })).toMatch(/already at "applied"/);
    // Skipped by a search while the run was open: nobody told the run.
    expect(applyRefusal(at("skipped"), run("working"), { step: "form" })).toMatch(/called it off/);
  });
  it("one assistant per job: the other one has to start over, or wait until the first is lost", () => {
    const job = { id: 7, stage: "ready" as Stage };
    const run = { status: "working" as const, assistant: "claude" as const, last_report_at: "2026-12-24T11:50:00Z" };
    expect(applyRefusal(job, run, { assistant: "codex", step: "form" }, now)).toMatch(/claude is working on job #7/);
    expect(applyRefusal(job, run, { assistant: "codex", step: "read" }, now)).toBeNull();
    expect(applyRefusal(job, run, { assistant: "claude", step: "form" }, now)).toBeNull();
    expect(applyRefusal(job, { ...run, last_report_at: "2026-12-24T11:00:00Z" }, { assistant: "codex", step: "form" }, now)).toBeNull();
  });
});

describe("nextRun", () => {
  const open: ApplyRun = { id: 1, job_id: 7, assistant: "claude", step: "send", status: "ready", needs: null, form_url: "https://example.com/1", answers: [], blanks: [], started_at: "", last_report_at: "" };
  it("a report with only answers or a form leaves the run where it is", () => {
    expect(nextRun(open, { assistant: "claude", answers: [{ question: "Nama", answer: "x" }] })).toMatchObject({ status: "ready", step: "send", form_url: open.form_url });
    expect(nextRun({ ...open, status: "needs_you", needs: "Login" }, { assistant: "claude", form_url: "https://example.com/2" })).toMatchObject({ status: "needs_you", needs: "Login" });
  });
  it("a new step means the assistant works again, and the old request is gone", () => {
    expect(nextRun({ ...open, status: "needs_you", needs: "Login" }, { assistant: "claude", step: "form" })).toMatchObject({ status: "working", step: "form", needs: null });
    expect(nextRun(undefined, { assistant: "codex" })).toMatchObject({ status: "working", step: "read", form_url: null });
  });
});

describe("marking as sent, and undoing it", () => {
  const job = { stage: "applied" as Stage, applied_at: "2026-12-24T01:00:00Z", next_action_note: "Follow-up kalau belum dibalas", waiting_on: null, todo: null };
  it("back to Siap dikirim takes the date and the follow-up off", () => {
    expect(stagePatch(job, "ready")).toMatchObject({ applied_at: null, interview_at: null, next_action_at: null, next_action_note: null });
    expect(stagePatch({ ...job, next_action_note: "Tanya Rina" }, "ready")).toMatchObject({ next_action_note: "Tanya Rina" });
  });
  it("keeps the date when a sent job is skipped, put back or moves on, but not as a job to apply to", () => {
    expect(stagePatch(job, "skipped")).toEqual({});
    expect(stagePatch({ ...job, stage: "skipped" }, "applied")).toEqual({});
    expect(stagePatch({ ...job, stage: "skipped" }, "ready")).toMatchObject({ applied_at: null, next_action_at: null });
    expect(stagePatch({ ...job, stage: "skipped", applied_at: null }, "new")).toEqual({});
    expect(stagePatch(job, "interview_hr")).not.toHaveProperty("applied_at");
  });
  it("the task for sending it is done once it is sent", () => {
    expect(stagePatch({ ...job, stage: "ready", waiting_on: "me", todo: "Rekam video" }, "applied")).toEqual({ waiting_on: null, todo: null });
    expect(stagePatch({ ...job, waiting_on: "me", todo: "Ikut tes" }, "assessment")).toEqual({});
  });
  it("the note about sending it goes to the notes, not on as the next step", () => {
    const ready = { ...job, stage: "ready" as Stage, next_action_note: "Klik Kirim di LinkedIn", notes: "Lewat Rina" };
    expect(stagePatch(ready, "applied")).toEqual({ next_action_note: null, notes: "Lewat Rina\nKlik Kirim di LinkedIn" });
    expect(stagePatch({ ...ready, notes: null }, "interview_hr")).toEqual({ next_action_note: null, notes: "Klik Kirim di LinkedIn" });
    expect(stagePatch({ ...ready, next_action_note: job.next_action_note }, "applied")).toEqual({});
  });
  it("the day the ad closes does not stay as a date to ask for news", () => {
    expect(stagePatch({ ...job, stage: "ready", next_action_at: "2026-12-27T02:00:00Z" }, "screening")).toEqual({ next_action_at: null });
  });
  it("a corrected sent date moves the follow-up counted from it, not one that the user chose", () => {
    const day = (d: number, h = 9) => new Date(2026, 11, d, h).toISOString();
    // Thursday 17 December + 3 working days = Tuesday 22; from Thursday 10 it is Tuesday 15.
    const sent = { stage: "applied" as Stage, applied_at: day(17, 14), next_action_at: day(22), next_action_note: FOLLOW_UP_NOTE, todo: null };
    expect(movedFollowUp(sent, day(10, 14), 3)).toEqual({ next_action_at: day(15) });
    for (const own of [{ next_action_at: day(23) }, { next_action_note: "Tanya Rina" }, { todo: "Ikut tes" }, { stage: "assessment" as Stage }, { applied_at: null }]) expect(movedFollowUp({ ...sent, ...own }, day(10, 14), 3)).toEqual({});
  });
  it("another CV does not keep the name of the one before", () => {
    const before = { cv_doc_url: "https://docs.google.com/a", cv_doc_label: "CV - Acme" };
    expect(cvLabelFor(before, "https://docs.google.com/a")).toBe("CV - Acme");
    expect(cvLabelFor(before, "https://docs.google.com/b")).toBeNull();
    expect(cvLabelFor({ ...before, cv_doc_url: null }, "https://docs.google.com/b")).toBe("CV - Acme");
  });
  it("a reply ends the follow-up and their turn", () => {
    expect(stagePatch({ ...job, waiting_on: "them" }, "interview_hr")).toEqual({ next_action_at: null, next_action_note: null, waiting_on: null });
    expect(stagePatch({ ...job, next_action_note: "Follow up if there is no reply" }, "assessment")).toEqual({ next_action_at: null, next_action_note: null });
    expect(stagePatch({ ...job, next_action_note: "Tanya Rina" }, "assessment")).toEqual({ next_action_at: null });
  });
  it("the task of a test does not go along to the interview", () => {
    const test = { ...job, stage: "assessment" as Stage, next_action_note: null, waiting_on: "me" as const, todo: "Ikut tes" };
    expect(stagePatch(test, "interview_hr")).toEqual({ waiting_on: null, todo: null });
    // The last day of the test is not a late question about the interview.
    expect(stagePatch({ ...test, next_action_at: "2026-12-27T02:00:00Z" }, "interview_hr")).toEqual({ waiting_on: null, todo: null, next_action_at: null });
    expect(stagePatch({ ...test, todo: null, waiting_on: null, next_action_at: "2026-12-27T02:00:00Z" }, "interview_hr")).toEqual({});
    // A rejection by mistake is undone with the task still there.
    expect(stagePatch(test, "rejected")).toEqual({});
    expect(stagePatch({ ...test, stage: "rejected" }, "assessment")).toEqual({});
  });
  it("keeps one salary line", () => {
    expect(withSalary(null, " Rp 12\n juta ")).toBe("Salary asked: Rp 12 juta");
    expect(withSalary("Lewat Rina\nSalary asked: 10", "12")).toBe("Lewat Rina\nSalary asked: 12");
  });
  it("suggests the salary that was asked for, not the current one", () => {
    const a = (question: string, answer: string) => ({ question, answer });
    expect(salaryAnswer([a("Gaji saat ini", "Rp 5 juta"), a("Salary currency", "IDR"), a("Ekspektasi gaji", "Rp 12 juta")])).toBe("Rp 12 juta");
    expect(salaryAnswer([a("Are you fine with the salary range?", "Yes")])).toBe("");
  });
  it("only real days up to today", () => {
    const at = new Date(2026, 11, 24, 9, 30);
    expect(sentOnDay("2026-12-24", at)).toEqual(at);
    expect(sentOnDay("2025-12-31", at)).toEqual(new Date(2025, 11, 31, 9, 30));
    for (const bad of ["2026-02-31", "2026-13-01", "0202-12-24", "2026-12-26", "2027-01-01", "kemarin", ""]) expect(sentOnDay(bad, at)).toBeNull();
  });
  it("follow-ups skip weekends over the year change", () => {
    // Thursday 24 December 2026 + 7 working days = Monday 4 January 2027.
    expect(addWorkingDays(new Date(2026, 11, 24, 22), 7)).toEqual(new Date(2027, 0, 4, 9));
    expect(addWorkingDays(new Date(2027, 0, 2), 1)).toEqual(new Date(2027, 0, 4, 9));
  });
  it("reads a job number only when it can be one", () => {
    expect(jobNumber("#199")).toBe(199);
    expect([jobNumber("12"), jobNumber("0"), jobNumber("-1"), jobNumber("1.5"), jobNumber("abc"), jobNumber("99999999999"), jobNumber(["1", "2"]), jobNumber(undefined)]).toEqual([12, null, null, null, null, null, null, null]);
  });
});
