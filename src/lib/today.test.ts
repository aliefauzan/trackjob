import { describe, expect, it } from "vitest";
import { todayTasks } from "./today";
import type { JobRow } from "./types";

const now = new Date("2026-12-24T12:00:00Z");
let id = 0;
const job = (p: Partial<JobRow>) => ({ id: ++id, company: "Acme", title: "Engineer", url: "https://a.co/1", stage: "applied", waiting_on: null, todo: null, interview_at: null, next_action_at: null, contact_name: null, contact_email: null, ...p }) as JobRow;

describe("todayTasks", () => {
  it("leaves out applications that only wait for a reply", () => {
    expect(todayTasks([job({}), job({ next_action_at: "2026-12-01T00:00:00Z" })], now)).toEqual([]);
  });
  it("merges the same task at the same company into one card", () => {
    const t = todayTasks([
      job({ company: "micro1", stage: "assessment", waiting_on: "me", todo: "Ikut interview AI", next_action_at: "2026-11-21T02:10:00Z" }),
      job({ company: "micro1", stage: "assessment", waiting_on: "me", todo: "Ikut interview AI", next_action_at: "2026-11-21T02:04:00Z" }),
    ], now);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ title: "Ikut interview AI", detail: "2 posisi", dueAt: "2026-11-21T02:04:00Z" });
  });
  it("puts the oldest due date first and ready applications last, as one card", () => {
    const t = todayTasks([
      job({ stage: "ready", company: "A" }), job({ stage: "ready", company: "B" }),
      job({ stage: "interview_hr", company: "C", interview_at: "2026-12-26T00:00:00Z" }),
      job({ stage: "assessment", company: "D", next_action_at: "2026-12-20T00:00:00Z" }),
    ], now);
    expect(t.map((x) => x.title)).toEqual(["Cek kabar dari D", "Siapin interview C", "Kirim 2 lamaran yang siap"]);
  });
  it("a single ready application opens its own form", () => {
    expect(todayTasks([job({ stage: "ready" })], now)[0].action).toEqual({ label: "Buka form", href: "https://a.co/1", external: true });
  });
});
