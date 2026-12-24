import { describe, expect, it } from "vitest";
import { canSend, columnOf, matchesSearch, nextStep, sendGroup, shortNote, sortMine, sortWaiting } from "./applications";
import type { ApplyRun, JobRow } from "./types";

const now = new Date("2026-12-24T12:00:00Z");
const job = (p: Partial<JobRow>) => ({ id: 1, stage: "applied", company: "Acme", title: "Dev", location: null, score: null, todo: null, waiting_on: null, interview_at: null, next_action_at: null, next_action_note: null, contact_name: null, contact_email: null, applied_at: null, stage_updated_at: "2026-12-01T00:00:00.000Z", ...p }) as JobRow;
const run = (p: Partial<ApplyRun>) => ({ job_id: 1, status: "working", needs: null, last_report_at: "2026-12-24T11:59:00Z", ...p }) as ApplyRun;

describe("nextStep", () => {
  it("shows what the assistant's run needs", () => {
    const ready = job({ stage: "ready" });
    expect(nextStep(ready, run({ status: "ready" }), now).text).toBe("Tinggal klik kirim");
    expect(nextStep(ready, run({ status: "needs_you", needs: "Login ke Acme" }), now)).toMatchObject({ text: "Login ke Acme", urgent: true });
    expect(nextStep(ready, run({ last_report_at: "2026-12-24T11:00:00Z" }), now).text).toBe("Asisten terputus");
    expect(nextStep(ready, run({ status: "stopped" }), now).text).toBe("Belum dikirim");
  });
  it("a due follow-up is a task only when there is someone to write to", () => {
    const due = { next_action_at: "2026-12-21T01:00:00.000Z" };
    expect(nextStep(job(due), undefined, now)).toEqual({ text: "Nunggu kabar", when: null, urgent: false });
    expect(nextStep(job({ ...due, contact_name: "Rina" }), undefined, now)).toEqual({ text: "Follow-up", when: { late: 3 }, urgent: true });
  });
  it("a date to check again is for waiting, not for a task that is yours now", () => {
    const later = { stage: "assessment", next_action_at: "2027-01-05T04:00:00.000Z", todo: "Balas email" } as const;
    expect(nextStep(job(later), undefined, now).when).toEqual({ iso: later.next_action_at, kind: "check" });
    expect(nextStep(job({ ...later, waiting_on: "me" }), undefined, now)).toEqual({ text: "Balas email", when: null, urgent: true });
  });
  it("prefers the short task over the note, and shows a coming interview first", () => {
    expect(nextStep(job({ stage: "assessment", next_action_note: "[14 Des] Kerjain tes. Batas besok." }), undefined, now).text).toBe("Kerjain tes");
    expect(nextStep(job({ stage: "assessment", todo: "Tes HackerRank", next_action_note: "x" }), undefined, now).text).toBe("Tes HackerRank");
    expect(nextStep(job({ stage: "interview_hr", interview_at: "2026-12-26T07:00:00.000Z" }), undefined, now)).toMatchObject({ text: "Interview", when: { kind: "coming" } });
  });
});

describe("lists", () => {
  it("counts as ready to send only what the user can send", () => {
    expect([undefined, run({ status: "ready" }), run({ status: "stopped" }), run({ last_report_at: "2026-12-24T11:00:00Z" }), run({}), run({ status: "needs_you" })].map((r) => canSend(r, now))).toEqual([true, true, true, true, false, false]);
  });
  it("an old interview date says nothing about a job that is not sent", () => {
    expect(nextStep(job({ stage: "ready", interview_at: "2026-12-26T07:00:00.000Z" }), undefined, now).text).toBe("Belum dikirim");
  });
  it("cleans a note", () => {
    expect(shortNote("17 Des: aplikasi lengkap (App ID 1). Tunggu.")).toBe("aplikasi lengkap (App ID 1)");
    expect(shortNote("User submit form (tab sudah terisi) [14 Des] Form diisi ulang")).toBe("Lo submit form (tab sudah terisi)");
    expect(shortNote("Submit 13 Des | 15 Des: dilihat")).toBe("Submit 13 Des");
    expect(shortNote("  ")).toBeNull();
    expect(shortNote(null)).toBeNull();
  });
  it("only an open run puts a job in a group", () => {
    expect([undefined, run({ status: "failed" }), run({ status: "needs_you" })].map(sendGroup)).toEqual(["none", "none", "needs_you"]);
  });
  it("puts every open stage in a column and closed ones in none", () => {
    expect([columnOf("ready"), columnOf("applied"), columnOf("interview_user"), columnOf("offer"), columnOf("rejected")]).toEqual(["ready", "waiting", "active", "offers", null]);
  });
  it("sorts", () => {
    const a = job({ id: 1, stage: "ready" });
    const b = job({ id: 2, stage: "assessment", next_action_at: "2026-12-01T00:00:00.000Z" });
    const c = job({ id: 3, stage: "ready" });
    expect([c, b, a].sort((x, y) => sortMine(x, y, new Map([[1, run({ status: "ready" })]]))).map((j) => j.id)).toEqual([1, 2, 3]);
    const sent = [job({ id: 1, applied_at: "2026-12-01T00:00:00.000Z" }), job({ id: 2, applied_at: "2026-12-05T00:00:00.000Z" }), job({ id: 3, stage: "assessment" })];
    expect(sent.sort(sortWaiting).map((j) => j.id)).toEqual([3, 2, 1]);
  });
  it("searches every word in company, title and place", () => {
    expect(matchesSearch(job({ company: "Acme Indonesia", title: "Backend Dev" }), "acme back")).toBe(true);
    expect(matchesSearch(job({}), "acme qa")).toBe(false);
  });
});
