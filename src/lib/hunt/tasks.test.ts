import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  runPipeline: vi.fn(),
  runHunt: vi.fn<(...args: unknown[]) => Promise<object>>(async () => ({})),
  acquireRun: vi.fn(),
  finishRun: vi.fn(async () => {}),
  appendEvents: vi.fn(async () => {}),
}));
vi.mock("../pipeline", () => ({ scrape: vi.fn(), scoreJobs: vi.fn(), wholeRating: vi.fn(), runPipeline: m.runPipeline }));
vi.mock("../refilter", () => ({ refilterJobs: vi.fn() }));
vi.mock("../enrich", () => ({ enrichLinkedin: vi.fn(), enrichAds: vi.fn() }));
vi.mock("./store", () => ({ acquireRun: m.acquireRun, finishRun: m.finishRun, listRuns: vi.fn(), appendEvents: m.appendEvents, isStopRequested: vi.fn(), stopReason: vi.fn(async () => null), RunBusyError: class extends Error {} }));
vi.mock("./run", async (orig) => ({ ...(await orig<typeof import("./run")>()), runHunt: m.runHunt }));
vi.mock("../auth", () => ({ currentOwnerId: async () => "owner-1" }));
vi.mock("../db", () => ({ getDb: vi.fn() }));

import { StopRequested, type Reporter } from "./reporter";
import { huntTask, pipelineTask, signinLineState, sourceScrapeArgs } from "./tasks";

describe("sourceScrapeArgs", () => {
  it("scrapes one source as the CLI flags would", () => {
    expect(sourceScrapeArgs("linkedin_guest", "day")).toEqual(["--within", "day", "--linkedin"]);
    expect(sourceScrapeArgs("kalibrr", undefined)).toEqual(["--within", "week", "--only", "kalibrr"]);
    expect(sourceScrapeArgs("remote", "week")).toEqual(["--within", "week", "--only", "remote"]);
  });

  it("refuses nodes without a Run button", () => {
    for (const node of ["linkedin_login", "threads_login", "firecrawl", "rate"] as const) {
      expect(() => sourceScrapeArgs(node, "week")).toThrow("has no Run button");
    }
  });
});

describe("signinLineState", () => {
  it("maps LOGIN_OK and LOGIN_NEEDED to the site's login node", () => {
    expect(signinLineState("threads", "LOGIN_OK threads: session saved.")).toEqual({ node: "threads_login", status: "done", note: "LOGIN_OK threads: session saved." });
    expect(signinLineState("linkedin", "LOGIN_NEEDED linkedin")).toEqual({ node: "linkedin_login", status: "login_needed", note: "LOGIN_NEEDED linkedin" });
    expect(signinLineState("linkedin", "Sign in to LinkedIn in the window that opened.")).toBeNull();
  });
});

describe("pipelineTask", () => {
  it("stopped mid-scrape: the source ends stopped, the steps not yet run skipped, the run stopped", async () => {
    m.acquireRun.mockResolvedValue({ id: 9 });
    m.runPipeline.mockImplementation(async (_p: unknown, r: Reporter) => {
      r.node("expire").state("running");
      r.node("expire").state("done");
      r.node("kalibrr").state("running");
      throw new StopRequested();
    });
    const lines: string[] = [];
    const out = await pipelineTask(5, { scheduled: true }, (l) => lines.push(l));

    expect(out).toEqual({ stopped: true, runId: 9 });
    expect(m.acquireRun).toHaveBeenCalledWith("pipeline", "schedule", { scheduled: true }, 5);
    const events = (m.appendEvents.mock.calls as unknown as [number, { node: string; kind: string; data: { status?: string } }[]][]).flatMap(([, e]) => e);
    const last = (node: string) => events.filter((e) => e.node === node && e.kind === "state").at(-1)?.data.status;
    expect(last("expire")).toBe("done");
    expect(last("kalibrr")).toBe("stopped");
    for (const node of ["refilter", "enrich", "rate", "shortlist", "tailor_notify"]) expect(last(node)).toBe("skipped");
    expect(m.finishRun).toHaveBeenCalledWith(9, "stopped", {});
    expect(lines).toEqual(["STOPPED 9 by user from the Hunt page"]);
  });
});

describe("huntTask", () => {
  it("rebuilds options from known keys and ignores scrapeExtra in the payload", async () => {
    m.acquireRun.mockResolvedValue({ id: 5 });
    await huntTask(1, { options: { within: "6h", top: 99, scrapeExtra: ["--pages", "999"], evil: 1 } as never }, () => {});
    const options = m.runHunt.mock.calls[0][0] as Record<string, unknown>;
    expect(options.scrapeExtra).toEqual([]);
    expect(options.within).toBe("6h");
    expect(options.top).toBe(15);
    expect(options).not.toHaveProperty("evil");
  });
});
