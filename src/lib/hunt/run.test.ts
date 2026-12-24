import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NodeReporter, Reporter } from "./reporter";
import type { NodeId, NodeStatus } from "./types";

const m = vi.hoisted(() => ({
  scrape: vi.fn(),
  scoreJobs: vi.fn(),
  refilterJobs: vi.fn(),
  expireStaleJobs: vi.fn(async () => 0),
  enrichLinkedin: vi.fn(),
  enrichAds: vi.fn(),
  finishRun: vi.fn(async () => {}),
  resolveScrapeOverrides: vi.fn(async () => ({})),
  activeAssistant: vi.fn(async (): Promise<string | null> => "claude"),
  checkAssistant: vi.fn(async (): Promise<{ state: string; kind?: string; detail: string; at: string }> => ({ state: "connected", detail: "", at: "" })),
  query: vi.fn((text: string): unknown[] => {
    void text;
    return [];
  }),
}));

vi.mock("../pipeline", () => ({ scrape: m.scrape, scoreJobs: m.scoreJobs }));
vi.mock("../filters", () => ({ expireStaleJobs: m.expireStaleJobs }));
vi.mock("../refilter", () => ({ refilterJobs: m.refilterJobs }));
vi.mock("../enrich", () => ({ enrichLinkedin: m.enrichLinkedin, enrichAds: m.enrichAds }));
vi.mock("./store", () => ({ finishRun: m.finishRun }));
vi.mock("./scrape-args", async () => ({ ...(await vi.importActual<object>("./scrape-args")), resolveScrapeOverrides: m.resolveScrapeOverrides }));
vi.mock("../auth", () => ({ currentOwnerId: async () => "owner-1" }));
vi.mock("../llm/assistants", () => ({ activeAssistant: m.activeAssistant, checkAssistant: m.checkAssistant }));
vi.mock("../db", () => ({
  getDb: () => (strings: TemplateStringsArray) => Promise.resolve(m.query(strings.join("?"))),
}));

import { StopRequested } from "./reporter";
import { DEFAULT_HUNT_OPTIONS, parseHuntArgs, runHunt, type HuntOptions } from "./run";

type Seen = { node: NodeId; status: NodeStatus; note?: string; extra?: Record<string, unknown> };

function fakeReporter(runId: number | null = 7) {
  const states: Seen[] = [];
  const errors: { node: NodeId; msg: string }[] = [];
  const checkStop = vi.fn(async () => {});
  const flush = vi.fn(async () => {});
  const reporter: Reporter = {
    runId,
    node(id): NodeReporter {
      return {
        state: (status, note, extra) => states.push({ node: id, status, note, extra }),
        progress() {},
        count() {},
        sub() {},
        job() {},
        error: (msg) => errors.push({ node: id, msg }),
      };
    },
    checkStop,
    flush,
  };
  const last = (node: NodeId) => states.filter((s) => s.node === node).at(-1)?.status;
  const firstRunning = () => [...new Set(states.filter((s) => s.status === "running").map((s) => s.node))];
  return { reporter, states, errors, checkStop, flush, last, firstRunning };
}

/** A step mock that reports its node running then done, like the real library functions. */
const stepping = (node: NodeId, result: unknown) =>
  async (...args: unknown[]) => {
    const r = args.find((a): a is Reporter => !!a && typeof a === "object" && "checkStop" in a)!;
    r.node(node).state("running");
    r.node(node).state("done");
    return result;
  };

const stats = { seen: 1, inserted: 1, filtered: 0, duplicates: 0, errors: 0, known: 0, dropped: 0, reasons: {} };
const opts = (o: Partial<HuntOptions> = {}): HuntOptions => ({ ...DEFAULT_HUNT_OPTIONS, scrapeExtra: ["--only", "kalibrr"], ...o });

beforeEach(() => {
  vi.clearAllMocks();
  m.scrape.mockImplementation(stepping("kalibrr", stats));
  m.refilterJobs.mockImplementation(stepping("refilter", { checked: 1, tally: {}, unchanged: 1 }));
  m.enrichLinkedin.mockImplementation(stepping("enrich", { attempted: 0, updated: 0, closed: 0, missing: 0, rateLimited: false }));
  m.enrichAds.mockImplementation(stepping("enrich", { attempted: 0, updated: 0, closed: 0, failed: 0 }));
  m.scoreJobs.mockImplementation(stepping("rate", { scored: 1, failed: 0 }));
  m.activeAssistant.mockResolvedValue("claude");
  m.checkAssistant.mockResolvedValue({ state: "connected", detail: "", at: "" });
  m.resolveScrapeOverrides.mockResolvedValue({});
  m.query.mockImplementation((text: string) => {
    if (text.includes("select 1")) return [{ "?column?": 1 }];
    if (text.includes("score is null")) return [{ id: 11 }];
    if (text.includes("from tasks")) return [];
    if (text.includes("group by source")) return [{ source: "kalibrr", n: 1 }];
    if (text.includes("order by score desc")) return [{ id: 11, title: "Backend Engineer", company: "Acme", location: "Jakarta", score: 80, source: "kalibrr" }];
    return [];
  });
});

describe("runHunt", () => {
  it("steps run in order and report states", async () => {
    const f = fakeReporter();
    const lines: string[] = [];
    const res = await runHunt(opts(), (l) => lines.push(l), f.reporter, { origin: "terminal" });

    expect(res.status).toBe("done");
    expect(f.firstRunning()).toEqual(["start", "kalibrr", "refilter", "enrich", "rate", "shortlist"]);
    for (const node of ["start", "kalibrr", "refilter", "enrich", "rate", "shortlist"] as NodeId[]) {
      expect(f.states.find((s) => s.node === node)?.status).toBe("running");
      expect(f.last(node)).toBe("done");
    }
    expect(f.states.find((s) => s.node === "start" && s.status === "done")?.extra).toEqual({
      within: "week",
      flags: { score: true, refilter: true, scrapeExtra: ["--only", "kalibrr"] },
      origin: "terminal",
      database: "up",
    });
    expect(m.scoreJobs).toHaveBeenCalledWith(expect.any(Function), [11], expect.anything());
    expect(res.perSource).toEqual({ kalibrr: 1 });
    expect(res.best.map((b) => b.id)).toEqual([11]);
    expect(m.finishRun).toHaveBeenCalledWith(7, "done", expect.anything());
    expect(f.flush.mock.invocationCallOrder.at(-1)!).toBeLessThan(m.finishRun.mock.invocationCallOrder[0]);
    // Terminal lines keep today's shape.
    expect(lines.some((l) => /^\n\[\d\d:\d\d:\d\d\] ── 2\/5 Scrape all sources \(posted within week\)$/.test(l))).toBe(true);
    expect(lines).toContain("1 new jobs: kalibrr 1");
    expect(lines).toContain("\nBest matches:");
  });

  it("stop mid-scrape skips the remaining steps and ends the run stopped", async () => {
    const f = fakeReporter();
    f.checkStop.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new StopRequested());
    m.scrape.mockImplementation(async (_p: unknown, _o: unknown, r: Reporter) => {
      r.node("kalibrr").state("running");
      await r.checkStop();
      r.node("kalibrr").state("done");
      return stats;
    });
    const lines: string[] = [];
    const res = await runHunt(opts(), (l) => lines.push(l), f.reporter);

    expect(res.status).toBe("stopped");
    for (const node of ["refilter", "enrich", "rate", "shortlist"] as NodeId[]) expect(f.last(node)).toBe("skipped");
    expect(f.last("kalibrr")).toBe("stopped");
    expect(lines).toContain("STOPPED 7 by user from the Hunt page");
    expect(m.refilterJobs).not.toHaveBeenCalled();
    expect(m.scoreJobs).not.toHaveBeenCalled();
    expect(m.finishRun).toHaveBeenCalledWith(7, "stopped", expect.anything());
    // The summary of what was saved is still returned.
    expect(res.perSource).toEqual({ kalibrr: 1 });
  });

  it("--no-score skips rating", async () => {
    const f = fakeReporter();
    const lines: string[] = [];
    await runHunt(opts({ score: false }), (l) => lines.push(l), f.reporter);
    expect(f.last("rate")).toBe("skipped");
    expect(m.scoreJobs).not.toHaveBeenCalled();
    expect(lines.some((l) => l.endsWith("── 4/5 Rate with Claude: skipped (--no-score)"))).toBe(true);
  });

  it("--no-refilter skips the re-check", async () => {
    const f = fakeReporter();
    await runHunt(opts({ refilter: false }), () => {}, f.reporter);
    expect(f.last("refilter")).toBe("skipped");
    expect(m.refilterJobs).not.toHaveBeenCalled();
  });

  it("re-checks only this run's jobs", async () => {
    const f = fakeReporter(42);
    await runHunt(opts(), () => {}, f.reporter);
    // The ads found earlier are only read again in the database: no page is opened for them.
    expect(m.expireStaleJobs).toHaveBeenCalledOnce();
    expect(m.refilterJobs).toHaveBeenCalledWith(expect.objectContaining({ runId: 42, dry: false, open: true }), expect.any(Function), expect.anything());
  });

  it("rate is skipped when the Claude CLI is logged out", async () => {
    m.checkAssistant.mockResolvedValue({ state: "login", kind: "login", detail: "", at: "" });
    const f = fakeReporter();
    await runHunt(opts(), () => {}, f.reporter);
    expect(f.states.filter((s) => s.node === "rate").at(-1)).toMatchObject({ status: "skipped", note: "Claude CLI is logged out" });
    expect(m.scoreJobs).not.toHaveBeenCalled();
  });

  it("rate names the chosen assistant when it is logged out", async () => {
    m.activeAssistant.mockResolvedValue("codex");
    m.checkAssistant.mockResolvedValue({ state: "login", kind: "login", detail: "", at: "" });
    const f = fakeReporter();
    const lines: string[] = [];
    await runHunt(opts(), (l) => lines.push(l), f.reporter);
    expect(m.checkAssistant).toHaveBeenCalledWith("codex");
    expect(lines).toContain("Skipped: Codex is not logged in. Run `codex login`, then press Rate in the app.");
    expect(f.states.filter((s) => s.node === "rate").at(-1)).toMatchObject({ status: "skipped", note: "Codex CLI is logged out" });
  });

  it("rate is skipped when every call would fail, but not after a passing problem", async () => {
    m.activeAssistant.mockResolvedValue("antigravity");
    for (const [state, kind, detail, runs] of [
      ["missing", "missing", 'Antigravity CLI not found ("agy"). Install it', 0],
      ["error", "disabled", "Antigravity error: not enabled for background work until …", 0],
      ["error", "timeout", "Antigravity CLI timed out after 60s", 1],
      ["error", "other", "Antigravity returned data that doesn't match the schema: 401 not logged in", 1],
    ] as const) {
      m.scoreJobs.mockClear();
      m.checkAssistant.mockResolvedValue({ state, kind, detail, at: "" });
      const lines: string[] = [];
      await runHunt(opts(), (l) => lines.push(l), fakeReporter().reporter);
      expect(m.scoreJobs).toHaveBeenCalledTimes(runs);
      expect(lines.includes(`Skipped: ${detail}`)).toBe(runs === 0);
    }
  });

  it("rating through an API key needs no assistant", async () => {
    m.activeAssistant.mockResolvedValue(null);
    const f = fakeReporter();
    const lines: string[] = [];
    await runHunt(opts(), (l) => lines.push(l), f.reporter);
    expect(m.checkAssistant).not.toHaveBeenCalled();
    expect(f.last("rate")).toBe("done");
    expect(lines.some((l) => l.endsWith("── 4/5 Rate 1 new jobs with AI"))).toBe(true);
  });

  it("rate is skipped when the worker is already rating", async () => {
    const base = m.query.getMockImplementation()!;
    m.query.mockImplementation((t: string) => (t.includes("from tasks") ? [{ id: 5 }] : base(t)));
    const f = fakeReporter();
    await runHunt(opts(), () => {}, f.reporter);
    expect(f.states.filter((s) => s.node === "rate").at(-1)).toMatchObject({ status: "skipped", note: "worker is already rating (task #5)" });
  });

  it("a guest 429 runs the other sources without LinkedIn", async () => {
    m.scrape.mockRejectedValueOnce(new Error("HTTP 429")).mockImplementation(stepping("kalibrr", stats));
    const f = fakeReporter();
    const lines: string[] = [];
    const res = await runHunt(opts({ scrapeExtra: [] }), (l) => lines.push(l), f.reporter);
    expect(res.status).toBe("done");
    expect(m.resolveScrapeOverrides).toHaveBeenNthCalledWith(1, ["--within", "week", "--threads"]);
    expect(m.resolveScrapeOverrides).toHaveBeenNthCalledWith(2, ["--no-linkedin", "--within", "week", "--threads"]);
    expect(lines.some((l) => l.includes("Scrape stopped (often LinkedIn HTTP 429). Running the other sources without LinkedIn…"))).toBe(true);
  });

  it("enrich ends warn when one half had errors", async () => {
    m.enrichAds.mockImplementation(async (_o: unknown, _p: unknown, r: Reporter) => {
      r.node("enrich").state("running");
      r.node("enrich").state("warn");
      return { attempted: 2, updated: 1, closed: 0, failed: 1 };
    });
    const f = fakeReporter();
    await runHunt(opts(), () => {}, f.reporter);
    expect(f.last("enrich")).toBe("warn");
  });

  it("a scrape that throws: refilter, enrich, rate and shortlist still run, the run ends done with the source failed", async () => {
    m.scrape.mockImplementation(async (_p: unknown, _o: unknown, r: Reporter) => {
      r.node("kalibrr").state("running");
      throw new TypeError("Cannot read properties of undefined (reading 'title')");
    });
    const f = fakeReporter();
    const lines: string[] = [];
    const res = await runHunt(opts(), (l) => lines.push(l), f.reporter);

    expect(res.status).toBe("done");
    expect(f.last("kalibrr")).toBe("failed");
    expect(f.errors).toContainEqual({ node: "kalibrr", msg: "Cannot read properties of undefined (reading 'title')" });
    for (const node of ["refilter", "enrich", "rate", "shortlist"] as NodeId[]) expect(f.last(node)).toBe("done");
    expect(m.refilterJobs).toHaveBeenCalled();
    expect(m.scoreJobs).toHaveBeenCalled();
    expect(lines).toContain("Scrape ended with an error; continuing with what was saved.");
    expect(lines).toContain("\nBest matches:");
    expect(m.finishRun).toHaveBeenCalledWith(7, "done", expect.anything());
  });

  it("a whole scrape that throws twice still goes on to rate and list", async () => {
    m.scrape.mockRejectedValue(new Error("boom"));
    const f = fakeReporter();
    const lines: string[] = [];
    const res = await runHunt(opts({ scrapeExtra: [] }), (l) => lines.push(l), f.reporter);
    expect(res.status).toBe("done");
    expect(lines).toContain("Other sources ended with an error; continuing with what was saved.");
    expect(f.last("shortlist")).toBe("done");
  });

  it("a failing rate step ends rate failed and the hunt still lists the matches", async () => {
    const base = m.query.getMockImplementation()!;
    m.query.mockImplementation((t: string) => {
      if (t.includes("score is null")) throw new Error("db gone");
      return base(t);
    });
    const f = fakeReporter();
    const lines: string[] = [];
    const res = await runHunt(opts(), (l) => lines.push(l), f.reporter);
    expect(res.status).toBe("done");
    expect(f.last("rate")).toBe("failed");
    expect(f.errors).toContainEqual({ node: "rate", msg: "db gone" });
    expect(lines).toContain("Rating failed: db gone");
    expect(f.last("shortlist")).toBe("done");
    expect(m.finishRun).toHaveBeenCalledWith(7, "done", expect.anything());
  });

  it("a failing enrich or shortlist step does not fail the hunt", async () => {
    m.enrichLinkedin.mockRejectedValue(new Error("x"));
    m.enrichAds.mockRejectedValue(new Error("y"));
    const base = m.query.getMockImplementation()!;
    m.query.mockImplementation((t: string) => {
      if (t.includes("group by source")) throw new Error("list gone");
      return base(t);
    });
    const f = fakeReporter();
    const lines: string[] = [];
    const res = await runHunt(opts(), (l) => lines.push(l), f.reporter);
    expect(res.status).toBe("done");
    expect(f.last("enrich")).toBe("failed");
    expect(f.last("rate")).toBe("done");
    expect(f.last("shortlist")).toBe("failed");
    expect(f.errors).toContainEqual({ node: "shortlist", msg: "list gone" });
    expect(lines).toContain("What's new ended with an error.");
  });

  it("a database that is down fails the hunt: the steps are skipped and the run ends failed", async () => {
    m.query.mockImplementation((t: string) => {
      if (t.includes("select 1")) throw new Error("db gone");
      return [];
    });
    const f = fakeReporter();
    await expect(runHunt(opts(), () => {}, f.reporter)).rejects.toThrow("db gone");
    expect(f.last("start")).toBe("failed");
    expect(f.last("rate")).toBe("skipped");
    expect(f.last("shortlist")).toBe("skipped");
    expect(m.finishRun).toHaveBeenCalledWith(7, "failed", expect.objectContaining({ error: "db gone" }));
  });

  it("taken over by a newer run: prints the takeover line and leaves the run failed", async () => {
    const f = fakeReporter();
    f.checkStop.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new StopRequested("taken_over"));
    const lines: string[] = [];
    const res = await runHunt(opts(), (l) => lines.push(l), f.reporter);
    expect(res.status).toBe("stopped");
    expect(lines).toContain("STOPPED 7: another run took over (no signal for 10 minutes)");
    expect(lines.some((l) => l.includes("by user from the Hunt page"))).toBe(false);
    expect(m.finishRun).not.toHaveBeenCalled();
    expect(f.last("refilter")).toBe("skipped");
  });

  it("without a run id it never touches the run store", async () => {
    const f = fakeReporter(null);
    await runHunt(opts(), () => {}, f.reporter);
    expect(m.finishRun).not.toHaveBeenCalled();
  });
});

describe("parseHuntArgs", () => {
  it("reads today's flags and passes the rest to scrape", () => {
    expect(parseHuntArgs([])).toEqual(DEFAULT_HUNT_OPTIONS);
    expect(parseHuntArgs(["--no-score", "--within", "day", "--top", "20", "--no-refilter", "--", "--only", "kalibrr"])).toEqual({
      within: "day",
      score: false,
      refilter: false,
      top: 20,
      scrapeExtra: ["--only", "kalibrr"],
    });
    expect(() => parseHuntArgs(["--within"])).toThrow("--within needs a value");
  });
  it("refuses a wrong flag before half an hour of searching", () => {
    expect(() => parseHuntArgs(["--only", "threads"])).toThrow("pnpm hunt -- --only threads");
    expect(() => parseHuntArgs(["--no-scores"])).toThrow("Unknown flag: --no-scores");
    expect(() => parseHuntArgs(["--within", "yesterday"])).toThrow("--within must be one of");
    expect(() => parseHuntArgs(["--", "--only", "indeed"])).toThrow("--only takes");
    expect(() => parseHuntArgs(["--top", "many"])).toThrow("--top must be a whole number");
  });
});
