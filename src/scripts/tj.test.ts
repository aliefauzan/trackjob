import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/db", () => ({ getDb: vi.fn(), closeDb: vi.fn(), DATA_DIR: "/tmp", BROWSER_PROFILE_DIR: "/tmp" }));

const job = vi.hoisted(() => ({ row: {} as Record<string, unknown>, changeStage: vi.fn(async () => undefined), updateJob: vi.fn(async () => {}) }));
const lists = vi.hoisted(() => ({ interviews: [] as unknown[], answers: [] as unknown[], best: [] as unknown[] }));
vi.mock("../lib/repo", () => ({ getJob: async () => job.row, updateJob: job.updateJob, listEvents: async () => [], listJobs: async () => [], followUpsDue: async () => [], upcomingInterviews: async () => lists.interviews, listAnswers: async () => lists.answers }));
vi.mock("../lib/best-matches", () => ({ bestMatches: async () => ({ jobs: lists.best }) }));
vi.mock("../lib/apply-runs", () => ({ latestApplyRuns: async () => new Map() }));
vi.mock("../lib/stage-hooks", () => ({ changeStage: job.changeStage }));

const saved = vi.hoisted(() => ({ llm: {} as Record<string, unknown>, writes: 0 }));
vi.mock("../lib/settings", async () => {
  const { automationConfigSchema, llmConfigSchema, searchConfigSchema } = await vi.importActual<typeof import("../lib/config")>("../lib/config");
  return {
    getConfig: async (key: string) => (key === "automation" ? automationConfigSchema.parse({ followUpAfterDays: 3 }) : key === "search" ? searchConfigSchema.parse({}) : llmConfigSchema.parse(saved.llm)),
    setConfig: async (_key: string, value: Record<string, unknown>) => {
      saved.writes++;
      saved.llm = value;
    },
  };
});

const { answers, assistant, addWorkingDays, ats, cvUrl, due, interviewNote, localIso, set, show, top, parseArgs, parseContact, readAnswers, sentIso, stage, yesNo } = await import("./tj");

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
    expect(() => readAnswers('[{"question":"Salary?","answer":"1"},{"question":"salary? ","answer":"2"}]')).toThrow("Entries 1 and 2 are the same question");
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
    // JavaScript reads these as May 2001, 2 January and 1 December.
    for (const v of ["5", "1/2/2027", "2026-12", "Jan 5 2027"]) expect(() => localIso(v)).toThrow("Not a date");
    expect(localIso("2026-12-18T07:45:00.000Z")).toBe("2026-12-18T07:45:00.000Z");
  });
  it("says it when an interview time is in the past or has no hour", () => {
    const now = new Date(2026, 11, 25, 9, 0);
    const note = (v: string) => interviewNote(v, localIso(v), now);
    expect(note("2027-01-05 10:00")).toBe("interview 2027-01-05 10:00");
    expect(note("2026-01-05 10:00")).toContain("in the past");
    expect(note("2026-12-30")).toContain("no time given");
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
    expect(parseContact("Rina HR rina@acme.co")).toEqual({ name: "Rina HR", email: "rina@acme.co" });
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
  it("keeps the name of the CV when there is no link", async () => {
    await run({ "cv-label": "CV - Acme" }, "applied");
    expect(job.updateJob).toHaveBeenCalledWith(7, expect.objectContaining({ cv_doc_label: "CV - Acme" }));
  });
  it("a withdrawn application has no follow-up", async () => {
    await run({}, "withdrawn");
    expect(job.updateJob).toHaveBeenCalledWith(7, { next_action_at: null });
  });
  it("--next 0 means no follow-up", async () => {
    await run({ next: "0" }, "applied");
    expect(job.updateJob).toHaveBeenCalledWith(7, expect.objectContaining({ next_action_at: null }));
  });
});

describe("tj output an assistant acts on", () => {
  const out = async (cmd: typeof show, ...pos: string[]) => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    log.mockClear();
    await cmd({ ownerId: "o", pos, opt: {}, json: false });
    return log.mock.calls.map((c) => String(c[0])).join("\n");
  };
  beforeEach(() => {
    vi.clearAllMocks();
    job.row = { id: 7, stage: "new", title: "Dev", company: "Acme", description_text: "Go and SQL" };
  });
  it("prints an answer in full: it goes into a form", async () => {
    const answer = `${"x".repeat(200)} end`;
    lists.answers = [{ question: "Why us?", answer, tags: null }];
    expect(await out(answers, "list")).toContain(answer);
  });
  it("says where the job ad is", async () => {
    expect(await out(show, "7")).toContain("pnpm tj show 7 --json");
  });
  it("shows the best matches of the app, and marks a guess", async () => {
    lists.best = [{ id: 1, stage: "new", title: "A", company: "Acme", source: "x", score: null, rank: 90 }, { id: 2, stage: "shortlisted", title: "B", company: "Acme", source: "x", score: 88, rank: 88 }];
    const text = await out(top, "5");
    expect(text).toMatch(/#1 +±90[^]*#2 +88/);
  });
  it("lists an interview only until it is over, like Hari ini", async () => {
    const at = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
    lists.interviews = [{ id: 1, stage: "interview_hr", title: "Over", company: "Acme", interview_at: at(-5) }, { id: 2, stage: "interview_hr", title: "Soon", company: "Acme", interview_at: at(5) }];
    const text = await out(due);
    expect(text).toContain("Interviews (1)");
    expect(text).not.toContain("Over");
  });
  it("set: only spaces clear a field, and a wrong mail address is refused", async () => {
    await out(set, "7", "todo=   ", "starred=");
    expect(job.updateJob).toHaveBeenCalledWith(7, { todo: null, starred: 0 });
    await expect(out(set, "7", "contact_email=Rina")).rejects.toThrow("Not a mail address");
    expect(job.updateJob).toHaveBeenCalledTimes(1);
  });
  it("set: another CV loses the old name, and a corrected sent date moves the follow-up", async () => {
    job.row = { id: 7, stage: "applied", cv_doc_url: "https://docs.google.com/a", cv_doc_label: "CV - Lama", applied_at: new Date(2026, 11, 17, 12).toISOString(), next_action_at: new Date(2026, 11, 22, 9).toISOString(), next_action_note: "Follow-up kalau belum dibalas", todo: null };
    await out(set, "7", "cv_doc_url=https://docs.google.com/b", "applied_at=2026-12-10");
    expect(job.updateJob).toHaveBeenLastCalledWith(7, expect.objectContaining({ cv_doc_label: null, next_action_at: new Date(2026, 11, 15, 9).toISOString() }));
  });
  it("refuses a career board that no hunt can read", async () => {
    await expect(out(ats, "add", "lever", "two words")).rejects.toThrow("Not a career board");
    await expect(out(ats, "remove", "nope")).rejects.toThrow("No career board");
  });
});
