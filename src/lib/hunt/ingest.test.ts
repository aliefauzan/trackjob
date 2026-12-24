import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extraSourcesSchema, searchConfigSchema, type SearchConfig } from "@/lib/config";
import type { SourceJob } from "@/lib/scraper/sources";
import type { ScrapeStats } from "@/lib/pipeline";
import type { Reporter } from "./reporter";
import { foldEvents } from "./state";
import type { EventKind, HuntEvent, NodeId } from "./types";

const repo = vi.hoisted(() => ({
  jobExists: vi.fn<(source: string, id: string) => Promise<boolean>>(),
  findDuplicate: vi.fn<(company: string, title: string) => Promise<unknown>>(),
  insertJob: vi.fn<(job: Record<string, unknown>) => Promise<number | null>>(),
}));
vi.mock("@/lib/repo", () => repo);
const settings = vi.hoisted(() => ({ getConfig: vi.fn() }));
vi.mock("@/lib/settings", () => settings);

// Glints runs in headless Chrome: hand it a page that shows two job cards.
const glintsCards = [
  { href: "https://glints.com/id/en/opportunities/jobs/backend-engineer/11111111-1111-1111-1111-111111111111", title: "Backend Engineer", company: "A", places: ["Jakarta"], lines: [], logo: null },
  { href: "https://glints.com/id/en/opportunities/jobs/go-developer/22222222-2222-2222-2222-222222222222", title: "Go Developer", company: "B", places: ["Bali"], lines: [], logo: null },
];
vi.mock("playwright", () => {
  const page = { goto: async () => ({ status: () => 200 }), waitForSelector: async () => null, waitForTimeout: async () => {}, evaluate: async () => glintsCards };
  const browser = { newPage: async () => page, close: async () => {} };
  return { chromium: { launch: async () => browser } };
});

import { ingestSourceJobs } from "./ingest";
import { StopRequested } from "./reporter";
import { fetchExtraSources } from "@/lib/scraper/sources";
import { scrape } from "@/lib/pipeline";

/** A reporter that keeps its events, so the real reducer can fold them. */
function memoryReporter(runId: number | null = 7) {
  const events: HuntEvent[] = [];
  const push = (node: NodeId, kind: EventKind, data: Record<string, unknown>) =>
    events.push({ id: events.length + 1, run_id: runId ?? 0, node, kind, data, at: new Date().toISOString() });
  const reporter: Reporter = {
    runId,
    node: (id) => ({
      state: (status, note, extra) => push(id, "state", { status, note, extra }),
      progress: (text) => push(id, "progress", { text }),
      count: (key, n = 1, reason) => push(id, "count", { key, n, reason }),
      sub: (name, key, n = 1) => push(id, "sub", { name, key, n }),
      job: (jobId) => push(id, "job", { jobId }),
      error: (msg) => push(id, "error", { msg }),
    }),
    checkStop: async () => {},
    flush: async () => {},
  };
  return { reporter, events };
}

const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

function job(over: Partial<SourceJob>): SourceJob {
  return {
    source: "jobstreet",
    external_id: "x",
    url: "https://example.com/job",
    title: "Backend Engineer",
    company: "Acme",
    company_logo: null,
    location: "Jakarta",
    employment_type: null,
    description_html: "",
    description_text: "",
    posted_at: daysAgo(1),
    salary: null,
    tags: [],
    query: "JobStreet: Backend",
    ...over,
  };
}

const newStats = (): ScrapeStats => ({ seen: 0, inserted: 0, filtered: 0, duplicates: 0, errors: 0, known: 0, dropped: 0, reasons: {} });

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  repo.jobExists.mockReset().mockResolvedValue(false);
  repo.findDuplicate.mockReset().mockResolvedValue(undefined);
  let next = 100;
  repo.insertJob.mockReset().mockImplementation(async () => next++);
});

describe("ingestSourceJobs", () => {
  const cfg: SearchConfig = searchConfigSchema.parse({ postedWithin: "any", maxJobAgeDays: 30, excludeTitleKeywords: ["senior"] });
  const sixJobs = [
    job({ external_id: "known", title: "Backend Engineer" }),
    job({ external_id: "dup", title: "Backend Developer", company: "DupCo" }),
    job({ external_id: "nokw", title: "Marketing Lead" }),
    job({ external_id: "old", title: "Backend Intern", posted_at: daysAgo(60) }),
    job({ external_id: "new", title: "Backend Engineer", company: "GoodCo" }),
    job({ external_id: "senior", title: "Senior Backend Engineer", company: "BigCo" }),
  ];

  it("invariant holds", async () => {
    repo.jobExists.mockImplementation(async (_s, id) => id === "known");
    repo.findDuplicate.mockImplementation(async (company) => (company === "DupCo" ? { id: 1 } : undefined));
    const { reporter, events } = memoryReporter();
    const stats = newStats();

    const ids = await ingestSourceJobs("jobstreet", sixJobs, { cfg, keywords: ["Backend"], stats, reporter, runId: 7 });

    const node = foldEvents(events).nodes.jobstreet!;
    expect(node.counts).toMatchObject({ seen: 6, inserted: 1, known: 1, duplicates: 1, filtered: 3 });
    const c = node.counts;
    expect(c.seen).toBe(c.inserted + c.known + c.duplicates + c.filtered);
    expect(node.reasons).toEqual({ "no keyword in title": 1, "too old": 1, 'title contains "senior"': 1 });
    expect(ids).toEqual([100]);
    expect(node.jobs).toEqual([100]);

    // ScrapeStats keep today's meaning: pre-filter drops are not "seen", they are "dropped".
    expect(stats).toMatchObject({ seen: 4, inserted: 1, known: 1, duplicates: 1, filtered: 1, dropped: 2 });
    expect(stats.reasons).toEqual({ "no keyword in title": 1, "too old": 1, 'title contains "senior"': 1 });
    expect(stats.boards?.jobstreet).toEqual({ fetched: 6, matched: 4, inserted: 1, skipped: 1 });
  });

  it("keeps software roles a board gave for the search, not every full-time job", async () => {
    const { reporter } = memoryReporter();
    const titles = ["Teknisi AC", "Site Supervisor", "Web Developer", "QA Tester"];
    const at = { cfg, keywords: ["Full Stack Developer", "Site Reliability Engineer"], reporter, runId: 7 };
    await ingestSourceJobs("glints", titles.map((title) => job({ source: "glints", external_id: title, title, tags: ["Full-Time"] })), { ...at, stats: newStats() });
    expect(repo.insertJob.mock.calls.map(([j]) => j.title)).toEqual(["Web Developer", "QA Tester"]);
    repo.insertJob.mockClear();
    // A career board lists all jobs of the company: there only your keywords count.
    await ingestSourceJobs("ats", [job({ source: "lever", title: "Web Developer" })], { ...at, stats: newStats() });
    expect(repo.insertJob).not.toHaveBeenCalled();
  });

  it("counts a posting outside the window as filtered", async () => {
    const { reporter, events } = memoryReporter();
    const stats = newStats();
    const week = searchConfigSchema.parse({ postedWithin: "week", maxJobAgeDays: 0 });
    await ingestSourceJobs("kalibrr", [job({ source: "kalibrr", posted_at: daysAgo(20) })], { cfg: week, keywords: ["Backend"], stats, reporter, runId: 7 });
    expect(foldEvents(events).nodes.kalibrr?.reasons).toEqual({ "outside posted window": 1 });
    expect(stats).toMatchObject({ seen: 0, dropped: 1 });
  });

  it("insert carries run and node", async () => {
    const { reporter } = memoryReporter();
    await ingestSourceJobs("jobstreet", [job({ external_id: "a" })], { cfg, keywords: ["Backend"], stats: newStats(), reporter, runId: 7 });
    expect(repo.insertJob).toHaveBeenCalledWith(expect.objectContaining({ hunt_run_id: 7, source_node: "jobstreet", external_id: "a" }));
  });

  it("counts sub-rows per company for career boards", async () => {
    const { reporter, events } = memoryReporter();
    const jobs = [job({ source: "greenhouse", external_id: "g1", company: "Grab" }), job({ source: "lever", external_id: "l1", company: "Xendit" })];
    await ingestSourceJobs("ats", jobs, { cfg, keywords: ["Backend"], stats: newStats(), reporter, runId: 7 });
    expect(foldEvents(events).nodes.ats?.subs).toEqual({ Grab: { seen: 1, inserted: 1 }, Xendit: { seen: 1, inserted: 1 } });
  });
});

describe("fetchExtraSources onSource", () => {
  it("source failure isolated", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 500 })));
    const cfg = extraSourcesSchema.parse({ jobstreet: true, glintsBrowser: true });
    const onSource = vi.fn<(node: NodeId, jobs: SourceJob[], errors: string[]) => Promise<void>>(async () => {});

    const out = await fetchExtraSources(cfg, ["Backend"], "week", () => {}, onSource);

    expect(onSource).toHaveBeenCalledTimes(2);
    expect(onSource).toHaveBeenNthCalledWith(1, "jobstreet", [], [expect.stringMatching(/^JobStreet: HTTP 500/)]);
    expect(onSource.mock.calls[1][0]).toBe("glints");
    expect(onSource.mock.calls[1][1]).toHaveLength(2);
    expect(onSource.mock.calls[1][2]).toEqual([]);
    // The return value is unchanged for callers that pass no onSource.
    expect(out.jobs).toHaveLength(2);
    expect(out.errors).toEqual([expect.stringMatching(/^JobStreet: HTTP 500/)]);
  });

  /** Exa's reply with one result, as its hosted MCP sends it. */
  const exaReply = (url: string, title: string, text: string) =>
    new Response(JSON.stringify({ result: { content: [{ type: "text", text: `Title: ${title}\nURL: ${url}\nPublished: N/A\nHighlights:\n${text}` }] } }));
  const webOnly = { enabled: true, web: true, threads: false, queries: ["backend threads jobs"] };

  it("web search alone keeps the Threads posts it finds", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => exaReply("https://www.threads.com/@acme/post/DarHc9OD91L", "We are hiring a Backend Developer", "Remote, apply now")));
    const cfg = extraSourcesSchema.parse({ agentReach: webOnly });
    const onSource = vi.fn<(node: NodeId, jobs: SourceJob[], errors: string[]) => Promise<void>>(async () => {});

    await fetchExtraSources(cfg, ["Backend"], "any", () => {}, onSource);

    expect(onSource).toHaveBeenCalledTimes(1);
    expect(onSource).toHaveBeenCalledWith("web", [expect.objectContaining({ source: "threads", external_id: "DarHc9OD91L" })], []);
  });

  it("a failed web search that names threads is still counted and printed", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("down", { status: 500 })));
    const search = searchConfigSchema.parse({ queries: [], remoteBoards: { enabled: false }, extraSources: { agentReach: webOnly } });
    settings.getConfig.mockImplementation(async (name: string) => (name === "search" ? search : { requestDelayMs: 0 }));
    const lines: string[] = [];
    const { reporter, events } = memoryReporter();

    const stats = await scrape((m) => lines.push(m), {}, reporter);

    expect(stats.errors).toBe(1);
    expect(lines).toContain('Source failed — web search "backend threads jobs": Exa HTTP 500');
    expect(foldEvents(events).nodes.web).toMatchObject({ status: "failed", counts: { errors: 1 } });
  });

  it("Stop also works while the full ads are fetched, after the last site", async () => {
    vi.stubGlobal("fetch", vi.fn());
    const search = searchConfigSchema.parse({ queries: [], remoteBoards: { enabled: false }, extraSources: { glintsBrowser: true, keywords: ["Backend", "Go"] } });
    settings.getConfig.mockImplementation(async (name: string) => (name === "search" ? search : { requestDelayMs: 0 }));
    const { reporter, events } = memoryReporter();
    let checks = 0;
    // The check right after the site passes; the user presses Stop then.
    reporter.checkStop = async () => {
      if (foldEvents(events).nodes.glints?.status === "done" && ++checks > 1) throw new StopRequested();
    };
    await expect(scrape(() => {}, {}, reporter)).rejects.toThrow(StopRequested);
  });
});
