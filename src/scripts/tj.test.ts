import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/db", () => ({ getDb: vi.fn(), closeDb: vi.fn(), DATA_DIR: "/tmp", BROWSER_PROFILE_DIR: "/tmp" }));

const job = vi.hoisted(() => ({ row: {} as Record<string, unknown>, changeStage: vi.fn(async () => undefined), updateJob: vi.fn(async () => {}) }));
vi.mock("../lib/repo", () => ({ getJob: async () => job.row, updateJob: job.updateJob }));
vi.mock("../lib/stage-hooks", () => ({ changeStage: job.changeStage }));

const saved = vi.hoisted(() => ({ llm: {} as Record<string, unknown>, writes: 0 }));
vi.mock("../lib/settings", async () => {
  const { automationConfigSchema, llmConfigSchema } = await vi.importActual<typeof import("../lib/config")>("../lib/config");
  return {
    getConfig: async (key: string) => (key === "automation" ? automationConfigSchema.parse({ followUpAfterDays: 3 }) : llmConfigSchema.parse(saved.llm)),
    setConfig: async (_key: string, value: Record<string, unknown>) => {
      saved.writes++;
      saved.llm = value;
    },
  };
});

const { assistant, addWorkingDays, cvUrl, localIso, parseArgs, parseContact, readAnswers, sentIso, stage, yesNo } = await import("./tj");

describe("tj helpers", () => {
  it("splits positionals, value flags and boolean flags", () => {
    expect(parseArgs(["12", "13", "applied", "--cv", "t.abc", "--json", "--next", "5"])).toEqual({ pos: ["12", "13", "applied"], opt: { cv: "t.abc", json: "true", next: "5" } });
    expect(() => parseArgs(["--note"])).toThrow("--note needs a value");
    // Was a note with the text "--date".
    expect(() => parseArgs(["7", "applied", "--note", "--date", "2026-12-14"])).toThrow("--note needs a value");
  });
  it("reads yes and no, and nothing else as no", () => {
    expect([yesNo("ya"), yesNo("on"), yesNo("tidak"), yesNo("0")]).toEqual([true, true, false, false]);
    expect(() => yesNo("maybe")).toThrow("Use yes or no");
  });
  it("reads an answers file, or says what is wrong with it", () => {
    expect(readAnswers('[{"question":" Salary? ","answer":5}]')).toEqual([{ question: "Salary?", answer: "5" }]);
    expect(() => readAnswers("nope")).toThrow("Not valid JSON");
    expect(() => readAnswers('{"question":"x"}')).toThrow("must be a JSON list");
    expect(() => readAnswers('[{"question":"x","answer":"y"},{"question":"","answer":"z"}]')).toThrow("Entry 2 has no question or no answer");
  });
  it("counts working days and lands at 09:00", () => {
    // Thursday 17 Dec 2026 + 7 working days = Monday 28 Dec 2026.
    const d = addWorkingDays(new Date(2026, 11, 17, 20, 0), 7);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 28, 9]);
    // Friday + 1 = Monday.
    expect(addWorkingDays(new Date(2026, 11, 18), 1).getDate()).toBe(21);
  });
  it("turns a tab id into a link and keeps a URL", () => {
    expect(cvUrl("t.abc", "https://docs.google.com/document/d/X")).toBe("https://docs.google.com/document/d/X/edit?tab=t.abc");
    expect(cvUrl("abc", "https://docs.google.com/document/d/X")).toBe("https://docs.google.com/document/d/X/edit?tab=t.abc");
    expect(cvUrl("https://a/b", "")).toBe("https://a/b");
    expect(() => cvUrl("t.abc", "")).toThrow("tj docs link");
    expect(() => cvUrl("CV Backend", "https://docs.google.com/document/d/X")).toThrow("Not a CV link");
  });
  it("reads local dates", () => {
    expect(new Date(localIso("2026-12-18 14:45")).getHours()).toBe(14);
    expect(() => localIso("soon")).toThrow("Not a date");
    expect(() => localIso("2026-02-31")).toThrow("Not a date");
    expect(() => localIso("2026-02-30 14:45")).toThrow("Not a date");
  });
  it("refuses a sent date that is still to come", () => {
    const now = new Date(2026, 11, 24, 9, 0);
    expect(sentIso("2026-12-24", now)).toBe(now.toISOString());
    expect(new Date(sentIso("2025-12-31", now)).getFullYear()).toBe(2025);
    expect(() => sentIso("2027-01-04", now)).toThrow("today or earlier");
    expect(() => sentIso("2026-12-24 21:00", now)).toThrow("today or earlier");
  });
  it("reads a contact", () => {
    expect(parseContact("Rina HR <rina@acme.co>")).toEqual({ name: "Rina HR", email: "rina@acme.co" });
    expect(parseContact("rina@acme.co")).toEqual({ name: "", email: "rina@acme.co" });
    expect(parseContact("Rina HR")).toEqual({ name: "Rina HR", email: null });
  });
});

describe("tj assistant", () => {
  const run = async (...pos: string[]) => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    log.mockClear();
    await assistant({ ownerId: "o", pos, opt: {}, json: false });
    return log.mock.calls.map((c) => String(c[0]));
  };
  beforeEach(() => void Object.assign(saved, { llm: { scoringModel: "opus" }, writes: 0 }));

  it("prints only the id, so a script can read it", async () => {
    expect(await run()).toEqual(["claude"]);
  });
  it("saves a new choice and keeps the other AI settings", async () => {
    await run("codex");
    expect(saved.llm).toMatchObject({ assistant: "codex", scoringModel: "opus" });
    expect(await run()).toEqual(["codex"]);
  });
  it("writes nothing when the choice is the same", async () => {
    await run("claude");
    expect(saved.writes).toBe(0);
  });
  it("refuses an unknown name", async () => {
    await expect(run("gemini")).rejects.toThrow("claude, codex, antigravity");
    expect(saved.writes).toBe(0);
  });
});

describe("tj stage", () => {
  const run = (opt: Record<string, string>, ...pos: string[]) => stage({ ownerId: "o", pos: ["7", ...pos], opt, json: false });
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "log").mockImplementation(() => {});
    job.row = { id: 7, stage: "ready", title: "Dev", company: "Acme", notes: "Salary asked: 10", next_action_at: "2026-12-01T00:00:00.000Z", next_action_note: null };
  });
  it("moves nothing when one of the options is wrong", async () => {
    for (const bad of [{ date: "kemarin" }, { date: "2099-01-01" }, { cv: "CV Backend" }, { interview: "soon" }, { next: "abc" }, { salry: "12" }] as Record<string, string>[]) {
      await expect(run(bad, "applied")).rejects.toThrow();
    }
    expect(job.changeStage).not.toHaveBeenCalled();
  });
  it("counts the follow-up from the day it was sent, with the days from Pengaturan, over an older date", async () => {
    // Thursday 17 December 2026 + 3 working days = Tuesday 22 December.
    await run({ date: "2026-12-17", salary: "12" }, "applied");
    expect(job.updateJob).toHaveBeenCalledWith(7, expect.objectContaining({ next_action_at: new Date(2026, 11, 22, 9).toISOString(), notes: "Salary asked: 12" }));
  });
  it("the note about sending it does not become the follow-up", async () => {
    job.row!.next_action_note = "Klik Kirim di LinkedIn";
    await run({ salary: "12" }, "applied");
    expect(job.updateJob).toHaveBeenCalledWith(7, expect.objectContaining({ next_action_note: "Follow-up kalau belum dibalas", notes: "Klik Kirim di LinkedIn\nSalary asked: 12" }));
  });
  it("--next 0 means no follow-up", async () => {
    await run({ next: "0" }, "applied");
    expect(job.updateJob).toHaveBeenCalledWith(7, expect.objectContaining({ next_action_at: null }));
  });
});
