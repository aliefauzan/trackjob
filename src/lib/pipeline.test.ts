import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NodeReporter, Reporter } from "./hunt/reporter";
import type { NodeId, NodeStatus } from "./hunt/types";

const m = vi.hoisted(() => ({
  autoScore: true,
  sessionLinkedin: true,
  searchPage: vi.fn(async () => []),
  fetchExtraSources: vi.fn(async () => {}),
  listJobs: vi.fn(async (): Promise<unknown[]> => []),
  getJob: vi.fn(),
  saveMatch: vi.fn(async () => {}),
  setStage: vi.fn(async () => {}),
  addEvent: vi.fn(async () => {}),
  latestDocument: vi.fn(async () => ({ id: 1 })),
  scoreJob: vi.fn(),
  tailorForJob: vi.fn(async () => {
    throw new Error("claude timed out");
  }),
}));

vi.mock("./settings", async () => {
  const { configSchemas } = await vi.importActual<typeof import("./config")>("./config");
  return {
    getConfig: async (key: keyof typeof configSchemas) => {
      const cfg = configSchemas[key].parse({}) as Record<string, unknown>;
      if (key === "search") return { ...cfg, queries: [{ keywords: "Go", location: "Indonesia", enabled: true, remoteOnly: false }], maxPagesPerQuery: 1, extraSources: { ...(cfg.extraSources as object), kalibrr: true, sessionFallback: { threads: false, linkedin: m.sessionLinkedin, maxSearches: 1 } }, remoteBoards: { ...(cfg.remoteBoards as object), enabled: false } };
      if (key === "automation") return { ...cfg, autoScore: m.autoScore, shortlistMinScore: 70, requestDelayMs: 0 };
      return cfg;
    },
    getProfile: async () => ({ cv: { name: "x" } }),
    setProfile: vi.fn(),
    safeJson: vi.fn(),
  };
});
vi.mock("./filters", async () => ({ ...(await vi.importActual<object>("./filters")), expireStaleJobs: async () => 0 }));
vi.mock("./repo", () => ({
  getMatch: () => ({ score: 90 }),
  listJobs: m.listJobs, getJob: m.getJob, saveMatch: m.saveMatch, setStage: m.setStage, addEvent: m.addEvent, latestDocument: m.latestDocument,
  jobExists: vi.fn(), findDuplicate: vi.fn(), insertJob: vi.fn(),
}));
vi.mock("./scraper/linkedin", () => ({ searchPage: m.searchPage, fetchDetail: vi.fn(), politeDelay: async () => {}, RateLimitedError: class extends Error {} }));
vi.mock("./scraper/sources", () => ({ fetchExtraSources: m.fetchExtraSources }));
vi.mock("./cv/portfolio", () => ({ loadPortfolio: async () => null, declaredSkills: async () => "<declared_skills>Terraform</declared_skills>", portfolioEvidence: vi.fn() }));
vi.mock("./llm/prompts", () => ({ scoreJob: m.scoreJob, cvToText: () => "cv", tailorForJob: m.tailorForJob }));

import { AssistantError } from "./llm/cli";
import { runPipeline, scoreJobs, scrape, wholeRating } from "./pipeline";
import { RateLimitedError } from "./scraper/linkedin";

function fakeReporter() {
  const states: { node: NodeId; status: NodeStatus }[] = [];
  const jobs: { node: NodeId; id: number }[] = [];
  const reporter: Reporter = {
    runId: 3,
    node(id): NodeReporter {
      return { state: (status) => states.push({ node: id, status }), progress() {}, count() {}, sub() {}, job: (jobId) => jobs.push({ node: id, id: jobId }), error() {} };
    },
    checkStop: async () => {},
    flush: async () => {},
  };
  const last = (node: NodeId) => states.filter((s) => s.node === node).at(-1)?.status;
  return { reporter, states, jobs, last };
}

const job = (id: number) => ({ id, stage: "new", title: "Backend", company: "Acme", scored_at: null });

beforeEach(() => {
  m.autoScore = true;
  m.sessionLinkedin = true;
  m.searchPage.mockResolvedValue([]);
  m.listJobs.mockImplementation(async () => [job(1), job(2)]);
  m.getJob.mockImplementation(async (id: number) => job(id));
  m.scoreJob.mockImplementation(async (j: { id: number }) => ({ score: j.id === 1 ? 90 : 40 }));
  m.latestDocument.mockResolvedValue({ id: 1 });
  m.addEvent.mockResolvedValue(undefined);
});

describe("LinkedIn without a connection", () => {
  it("is failed when no search page opened, and only partly failed when some did", async () => {
    m.searchPage.mockRejectedValue(new Error("fetch failed"));
    const off = fakeReporter();
    await scrape(() => {}, { linkedinOnly: true }, off.reporter);
    expect(off.last("linkedin_guest")).toBe("failed");

    m.searchPage.mockResolvedValueOnce([]).mockRejectedValue(new Error("fetch failed"));
    const some = fakeReporter();
    const queries = ["Go", "Python"].map((keywords) => ({ keywords, location: "Indonesia", enabled: true, remoteOnly: false }));
    await scrape(() => {}, { linkedinOnly: true, search: { queries } }, some.reporter);
    expect(some.last("linkedin_guest")).toBe("warn");
  });
});

describe("scheduled search", () => {
  it("goes on with the other sites and the rating when LinkedIn refuses and your login may not be used", async () => {
    m.sessionLinkedin = false;
    m.searchPage.mockRejectedValue(new RateLimitedError());
    m.fetchExtraSources.mockClear();
    const { reporter, last } = fakeReporter();
    await runPipeline(() => {}, reporter);
    expect(m.fetchExtraSources).toHaveBeenCalledTimes(1);
    expect([last("linkedin_guest"), last("rate")]).toEqual(["rate_limited", "done"]);
  });
});

describe("scrape", () => {
  it("--linkedin reads no other site, also no career pages", async () => {
    m.fetchExtraSources.mockClear();
    await scrape(() => {}, { linkedinOnly: true });
    expect(m.fetchExtraSources).not.toHaveBeenCalled();
    await scrape(() => {});
    expect(m.fetchExtraSources).toHaveBeenCalledTimes(1);
  });
});

describe("runPipeline reporting", () => {
  it("reports shortlist: running, a job per shortlisted id, done", async () => {
    const f = fakeReporter();
    await runPipeline(() => {}, f.reporter);
    const shortlist = f.states.filter((s) => s.node === "shortlist").map((s) => s.status);
    expect(shortlist).toEqual(["running", "done"]);
    expect(f.jobs.filter((j) => j.node === "shortlist").map((j) => j.id)).toEqual([1]);
    expect(f.last("rate")).toBe("done");
    expect(f.last("expire")).toBe("done");
    expect(f.last("refilter")).toBe("skipped");
    expect(f.last("enrich")).toBe("skipped");
    expect(f.last("tailor_notify")).toBe("done");
  });

  it("marks shortlist skipped when rating is off", async () => {
    m.autoScore = false;
    const f = fakeReporter();
    await runPipeline(() => {}, f.reporter);
    expect(f.last("rate")).toBe("skipped");
    expect(f.last("shortlist")).toBe("skipped");
  });

  it("sends tailoring progress to tailor_notify, so a long tailoring run does not look dead", async () => {
    m.latestDocument.mockResolvedValue(null as never);
    const progress: { node: NodeId; text: string }[] = [];
    const errors: { node: NodeId; msg: string }[] = [];
    const reporter: Reporter = {
      runId: 3,
      node: (id): NodeReporter => ({ state() {}, progress: (text) => progress.push({ node: id, text }), count() {}, sub() {}, job() {}, error: (msg) => errors.push({ node: id, msg }) }),
      checkStop: async () => {},
      flush: async () => {},
    };
    const lines: string[] = [];
    await runPipeline((l) => lines.push(l), reporter);
    const tn = progress.filter((p) => p.node === "tailor_notify").map((p) => p.text);
    expect(tn).toContain("Acme: Tailoring CV and writing cover letter…");
    expect(lines).toContain("[Acme] Tailoring CV and writing cover letter…");
    expect(errors.filter((e) => e.node === "tailor_notify").map((e) => e.msg)).toContain("Acme: claude timed out");
  });
});

describe("runPipeline without a working assistant", () => {
  it("does not try every CV when the first one finds a dead login", async () => {
    m.latestDocument.mockResolvedValue(null as never);
    m.tailorForJob.mockClear();
    m.tailorForJob.mockRejectedValue(new AssistantError("Claude error: Not logged in", "login") as never);
    await runPipeline(() => {});
    expect(m.tailorForJob).toHaveBeenCalledTimes(1);
  });
});

describe("scoreJobs", () => {
  it("counts the skills ticked in the settings, also without a portfolio folder", async () => {
    await scoreJobs(() => {}, [1]);
    expect(m.scoreJob).toHaveBeenCalledWith(expect.anything(), "cv\n\n<declared_skills>Terraform</declared_skills>");
  });

  it("makes the first call alone, then three at a time", async () => {
    m.listJobs.mockResolvedValue(Array.from({ length: 7 }, (_, i) => ({ id: i + 1, title: "t", company: "c", stage: "new" })));
    let running = 0;
    const seen: number[] = [];
    m.scoreJob.mockImplementation(async () => {
      seen.push(++running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return { score: 10 };
    });
    await scoreJobs(() => {});
    expect(seen.slice(0, 2)).toEqual([1, 1]);
    expect(Math.max(...seen)).toBe(3);
  });

  const many = Array.from({ length: 200 }, (_, i) => job(i + 1));

  it("stops the queue when the assistant is logged out, instead of failing 200 times", async () => {
    m.listJobs.mockImplementation(async () => many);
    m.scoreJob.mockRejectedValue(new AssistantError("Codex error: your refresh token was revoked", "login"));
    const f = fakeReporter();
    await expect(scoreJobs(() => {}, undefined, f.reporter)).rejects.toThrow(/Codex error: your refresh token was revoked/);
    expect(m.scoreJob).toHaveBeenCalledTimes(1);
    expect(f.last("rate")).toBe("failed");
  });

  it("keeps the scores from before the login expired and says how many are left", async () => {
    m.listJobs.mockImplementation(async () => many);
    m.scoreJob.mockImplementation(async (j: { id: number }) => {
      if (j.id > 10) throw new AssistantError("Claude error: Not logged in", "login");
      return { score: 50 };
    });
    const notes: (string | undefined)[] = [];
    const f = fakeReporter();
    const reporter: Reporter = { ...f.reporter, node: (id) => ({ ...f.reporter.node(id), state: (_s, note) => notes.push(note) }) };
    const res = await scoreJobs(() => {}, undefined, reporter);
    expect(res.scored).toBe(10);
    expect(res.failed).toBeLessThanOrEqual(3);
    expect(notes.at(-1)).toMatch(/scoring calls failed, 18\d not tried: Claude error: Not logged in/);
    // The task ends as failed, so the page says why and offers "Coba lagi".
    expect(() => wholeRating(res)).toThrow(/after 10 rated, \d failed, 18\d not tried: Claude error: Not logged in/);
    expect(wholeRating({ scored: 2, failed: 1 })).toEqual({ scored: 2, failed: 1 });
  });

  it("a job ad that quotes a login error does not stop the queue", async () => {
    m.listJobs.mockImplementation(async () => many);
    m.scoreJob.mockImplementation(async (j: { id: number }) => {
      if (j.id === 1) throw new AssistantError("Codex returned data that doesn't match the schema: 401 not logged in, sign in again");
      return { score: 50 };
    });
    expect(await scoreJobs(() => {})).toMatchObject({ scored: 199, failed: 1 });
  });

  it("stops after five failures in a row, instead of waiting hours for an AI that hangs", async () => {
    m.listJobs.mockImplementation(async () => many);
    m.scoreJob.mockRejectedValue(new AssistantError("Claude CLI timed out after 120s", "timeout"));
    await expect(scoreJobs(() => {})).rejects.toThrow(/All \d scoring calls failed, 19\d not tried: Claude CLI timed out/);
    expect(m.scoreJob.mock.calls.length).toBeLessThan(9);
  });

  it("does not count unusable answers: a few strange ads must not end the run", async () => {
    m.listJobs.mockImplementation(async () => many);
    m.scoreJob.mockImplementation(async (j: { id: number }) => {
      if (j.id < 20) throw new AssistantError("Claude returned data that doesn't match the schema", "answer");
      return { score: 50 };
    });
    expect(await scoreJobs(() => {})).toMatchObject({ scored: 181, failed: 19 });
  });

  it("skips a job that was deleted meanwhile, and survives a failed history line", async () => {
    m.listJobs.mockImplementation(async () => [job(1), job(2), job(3)]);
    m.getJob.mockImplementation(async (id: number) => (id === 1 ? undefined : job(id)));
    m.scoreJob.mockImplementation(async (j: { id: number }) => {
      if (j.id === 2) throw new AssistantError("bad", "answer");
      return { score: 50 };
    });
    m.addEvent.mockRejectedValue(new Error("violates foreign key constraint"));
    expect(await scoreJobs(() => {})).toMatchObject({ failed: 1 });
    expect(m.scoreJob.mock.calls.map(([j]) => (j as { id: number }).id)).toEqual([2, 3]);
  });

  it("goes on after a failure that concerns one job", async () => {
    m.scoreJob.mockImplementation(async (j: { id: number }) => {
      if (j.id === 1) throw new Error("Claude CLI timed out after 120s");
      return { score: 50 };
    });
    expect(await scoreJobs(() => {})).toMatchObject({ scored: 1, failed: 1 });
  });
});
