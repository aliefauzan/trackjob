import { describe, expect, it } from "vitest";
import { byInterview, prepStatus, type PrepJob } from "./prep-status";

const now = new Date(2026, 11, 24, 12);
const at = (d: number, h = 10, m = 4) => new Date(2026, 11, d, h, m).toISOString();
const job = (over: Partial<PrepJob> = {}): PrepJob => ({ stage: "assessment", interview_at: null, next_action_at: null, todo: null, ...over });

describe("prepStatus", () => {
  it.each<[string, Partial<PrepJob>, string, string]>([
    ["interview later today", { interview_at: at(24, 15, 0) }, "Interview hari ini 15.00", "soon"],
    ["interview runs now, like on Hari ini", { interview_at: at(24, 11, 30) }, "Interview hari ini 11.30", "soon"],
    ["interview tomorrow wins over a task", { interview_at: at(25), todo: "Kirim berkas" }, "Interview besok 10.04", "soon"],
    ["interview next week", { interview_at: at(30) }, "Interview 30 Des 10.04", "plain"],
    ["the task the user has", { todo: "Ikut tes AI", next_action_at: at(1) }, "Ikut tes AI", "plain"],
    ["late", { next_action_at: at(20) }, "Telat 4 hari", "late"],
    ["their turn, set by hand", { next_action_at: at(20), waiting_on: "them" }, "Nunggu kabar", "plain"],
    ["due today", { next_action_at: at(24, 9) }, "Jatuh tempo hari ini", "soon"],
    ["interview over, date was the interview", { interview_at: at(18), next_action_at: at(18) }, "Interview terakhir 18 Des", "plain"],
    ["interview over, follow-up late", { interview_at: at(16), next_action_at: at(18) }, "Telat 6 hari", "late"],
    ["nothing to do", {}, "Nunggu kabar", "plain"],
    ["screening", { stage: "screening", next_action_at: at(30) }, "Berkas lagi diperiksa", "plain"],
  ])("%s", (_name, over, text, tone) => {
    expect(prepStatus(job(over), now)).toEqual({ text, tone });
  });
});

it("byInterview puts the soonest coming interview first", () => {
  const a = job({ interview_at: at(18) });
  const b = job({ interview_at: at(30) });
  const c = job({ interview_at: at(26) });
  expect(byInterview([a, b, c], now)).toEqual([c, b, a]);
});
