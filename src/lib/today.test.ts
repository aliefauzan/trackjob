import { describe, expect, it } from "vitest";
import { todayTasks, yourTurn } from "./today";
import type { ApplyRun, JobRow } from "./types";

const now = new Date("2026-12-24T12:00:00Z");
let id = 0;
const job = (p: Partial<JobRow>) => ({ id: ++id, company: "Acme", title: "Engineer", url: "https://a.co/1", stage: "applied", waiting_on: null, todo: null, interview_at: null, next_action_at: null, contact_name: null, contact_email: null, ...p }) as JobRow;

describe("todayTasks", () => {
  it("leaves out applications that only wait for a reply", () => {
    expect(todayTasks([job({}), job({ next_action_at: "2026-12-01T00:00:00Z" })], new Map(), now)).toEqual([]);
  });
  it("merges the same task at the same company into one card", () => {
    const t = todayTasks([
      job({ company: "Example AI", stage: "assessment", waiting_on: "me", todo: "Ikut interview AI", next_action_at: "2026-11-21T02:10:00Z" }),
      job({ company: "Example AI", stage: "assessment", waiting_on: "me", todo: "Ikut interview AI", next_action_at: "2026-11-21T02:04:00Z" }),
    ], new Map(), now);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ title: "Ikut interview AI", detail: "2 posisi", dueAt: "2026-11-21T02:04:00Z", action: { href: "/lamaran?view=list&q=Example+AI" } });
  });
  it("puts the oldest due date first and ready applications last, as one card", () => {
    const t = todayTasks([
      job({ stage: "ready", company: "A" }), job({ stage: "ready", company: "B" }),
      job({ stage: "interview_hr", company: "C", interview_at: "2026-12-30T00:00:00Z" }),
      job({ stage: "assessment", company: "D", next_action_at: "2026-12-20T00:00:00Z" }),
    ], new Map(), now);
    expect(t.map((x) => x.title)).toEqual(["Cek kabar dari D", "Siapin interview C", "Kirim 2 lamaran yang siap"]);
  });
  it("an offer and an interview tomorrow come before old follow-ups", () => {
    const old = ["D", "E", "F", "G"].map((company) => job({ stage: "assessment", company, next_action_at: "2026-12-01T00:00:00Z" }));
    const t = todayTasks([...old, job({ stage: "offer", company: "O" }), job({ stage: "interview_hr", company: "C", interview_at: "2026-12-25T02:00:00Z" })], new Map(), now);
    expect(t.slice(0, 2).map((x) => x.title)).toEqual(["Siapin interview C", "Balas offer dari O"]);
  });
  it("a date still to come is not when a task of yours is due", () => {
    const [t] = todayTasks([job({ stage: "assessment", waiting_on: "me", todo: "Balas email", next_action_at: "2027-01-05T04:00:00Z" })], new Map(), now);
    expect(t).toMatchObject({ title: "Balas email", dueAt: null });
  });
  it("asks for the result once the interview is over", () => {
    const [t] = todayTasks([job({ id: 7, stage: "interview_hr", interview_at: "2026-12-18T06:45:00Z", next_action_at: "2026-12-18T06:45:00Z" })], new Map(), now);
    expect(t).toMatchObject({ title: "Tanya hasil interview ke Acme", action: { label: "Tulis pesan", href: "/jobs/7?tab=messages" } });
  });
  it("a single ready application opens its own form", () => {
    expect(todayTasks([job({ stage: "ready" })], new Map(), now)[0].action).toEqual({ label: "Buka form", href: "https://a.co/1", external: true });
  });
  it("an offer is yours to answer, with no interview left to prepare", () => {
    const [t] = todayTasks([job({ id: 9, stage: "offer", interview_at: "2026-12-26T00:00:00Z" })], new Map(), now);
    expect(t).toMatchObject({ title: "Balas offer dari Acme", dueAt: null, action: { href: "/jobs/9?tab=messages" } });
  });
  it("gives tj due the same work", () => {
    const [send, stuck, late, theirs, coming] = [
      job({ stage: "ready" }), job({ stage: "ready" }), job({ stage: "assessment", waiting_on: "me", todo: "Balas email" }),
      job({ next_action_at: "2026-12-01T00:00:00Z" }), job({ stage: "interview_hr", interview_at: "2026-12-26T00:00:00Z" }),
    ];
    const runs = new Map([[stuck.id, { status: "needs_you", last_report_at: "2026-12-24T11:55:00Z" } as ApplyRun]]);
    expect(yourTurn([send, stuck, late, theirs, coming], runs, now)).toEqual({ followUps: [late], ready: [send], stuck: [stuck] });
  });
  describe("with an assistant", () => {
    const run = (job_id: number, p: Partial<ApplyRun>) => new Map([[job_id, { job_id, assistant: "claude", status: "working", needs: null, last_report_at: "2026-12-24T11:55:00Z", ...p } as ApplyRun]]);
    it("says what a stuck assistant needs and leads to that application", () => {
      const j = job({ stage: "ready", todo: "Kirim lamaran" });
      expect(todayTasks([j], run(j.id, { status: "needs_you", needs: "Login ke LinkedIn di Chrome" }), now)).toEqual([
        { jobs: [j], title: "Login ke LinkedIn di Chrome", detail: "Lamaran Acme, Engineer", dueAt: null, action: { label: "Lanjutin lamaran", href: `/lamaran/kirim?job=${j.id}` }, stuck: true },
      ]);
    });
    it("never opens a second, empty form when one is filled in", () => {
      const j = job({ stage: "ready" });
      expect(todayTasks([j], run(j.id, { status: "ready" }), now)[0].action).toEqual({ label: "Cek dan kirim", href: `/lamaran/kirim?job=${j.id}` });
    });
    it("asks nothing while the assistant works, until it is lost", () => {
      const j = job({ stage: "ready" });
      expect(todayTasks([j], run(j.id, {}), now)).toEqual([]);
      expect(todayTasks([j], run(j.id, { last_report_at: "2026-12-24T09:00:00Z" }), now)).toHaveLength(1);
      expect(todayTasks([j], run(j.id, { status: "stopped" }), now)[0].action.label).toBe("Buka form");
    });
  });
});
