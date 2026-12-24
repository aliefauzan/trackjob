import { describe, expect, it } from "vitest";
import { infoNotes, nextStep } from "./next-step";
import type { ApplyRun, JobRow } from "./types";

const now = new Date("2026-12-24T10:00:00Z");
const job = (o: Partial<JobRow>) =>
  ({ id: 1, title: "Backend Engineer", company: "Acme", url: "https://acme.test/form", stage: "new", waiting_on: null, todo: null, interview_at: null, next_action_at: null, next_action_note: null, contact_name: null, contact_email: null, ...o }) as JobRow;
const run = (o: Partial<ApplyRun>) =>
  ({ id: 1, job_id: 1, assistant: "claude", step: "form", status: "working", needs: null, form_url: null, answers: [], blanks: [], started_at: now.toISOString(), last_report_at: now.toISOString(), ...o }) as ApplyRun;

describe("nextStep", () => {
  it("is empty for a new job without notes and for a closed one", () => {
    expect(nextStep(job({}), undefined, now)).toBeNull();
    expect(nextStep(job({ stage: "rejected", next_action_note: "x" }), undefined, now)).toBeNull();
  });

  it("follows the assistant while its run is open", () => {
    expect(nextStep(job({ stage: "ready" }), run({ status: "ready", form_url: "https://acme.test/form" }), now)).toMatchObject({ title: "Tinggal lo klik kirim", action: "form" });
    expect(nextStep(job({}), run({ status: "needs_you", needs: "Login dulu" }), now)).toMatchObject({ detail: "Login dulu", action: "queue" });
    expect(nextStep(job({}), run({ last_report_at: "2026-12-24T09:00:00Z" }), now)).toMatchObject({ title: "Asistennya terputus" });
  });

  it("forgets a run once the application is out", () => {
    expect(nextStep(job({ stage: "applied" }), run({ status: "ready" }), now)).toBeNull();
  });

  it("asks for the interview result after the interview", () => {
    const step = nextStep(job({ stage: "interview_hr", interview_at: "2026-12-18T06:45:00Z", next_action_at: "2026-12-18T06:45:00Z" }), undefined, now);
    expect(step).toMatchObject({ tone: "red", title: "Tanya hasil interview", detail: "Sudah 6 hari sejak interview dan belum ada kabar.", action: "message" });
  });

  it("does not ask for the result while the interview runs", () => {
    expect(nextStep(job({ stage: "interview_hr", interview_at: "2026-12-24T09:30:00Z" }), undefined, now)).toMatchObject({ action: "prep" });
  });

  it("counts calendar days since the interview", () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
    expect(nextStep(job({ stage: "interview_hr", interview_at: at(18, 14), next_action_at: at(18, 14) }), undefined, new Date(2026, 11, 25, 8))?.detail).toBe("Sudah 7 hari sejak interview dan belum ada kabar.");
  });

  it("points at the material before the interview", () => {
    expect(nextStep(job({ stage: "interview_user", interview_at: "2026-12-26T06:45:00Z" }), undefined, now)).toMatchObject({ action: "prep", dueAt: "2026-12-26T06:45:00Z" });
  });

  it("shows whose turn it is when they have to move", () => {
    expect(nextStep(job({ stage: "applied", next_action_at: "2027-01-05T00:00:00Z" }), undefined, now)).toMatchObject({ tone: "plain", title: "Giliran mereka", dueAt: "2027-01-05T00:00:00Z" });
    // Their turn is never "Telat 7 hari".
    expect(nextStep(job({ stage: "applied", next_action_at: "2026-12-17T00:00:00Z", next_action_note: "x" }), undefined, now)).toMatchObject({ title: "Giliran mereka", dueAt: null });
  });

  it("a closed job still shows why it ended", () => {
    expect(infoNotes(job({ stage: "rejected", notes: "Lewat Rina", next_action_note: "15 Des: ditolak lewat email" }))).toBe("15 Des: ditolak lewat email\nLewat Rina");
    expect(infoNotes(job({ stage: "rejected", next_action_note: "Follow-up kalau belum dibalas" }))).toBeNull();
    expect(infoNotes(job({ stage: "applied", notes: "x", next_action_note: "y" }))).toBe("x");
  });

  it("uses the short task as the title", () => {
    expect(nextStep(job({ stage: "assessment", waiting_on: "me", todo: "Ikut interview AI" }), undefined, now)).toMatchObject({ title: "Ikut interview AI", action: null });
  });
});
