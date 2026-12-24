import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Reporter } from "./hunt/reporter";
import { StopRequested } from "./hunt/reporter";

const day = 86_400_000;
const iso = (ms: number) => new Date(Date.now() - ms).toISOString();

const h = vi.hoisted(() => ({
  rows: [] as Record<string, unknown>[],
  queries: [] as { text: string; values: unknown[] }[],
  fetchDetail: vi.fn(),
  skipJob: vi.fn(async () => true),
}));

vi.mock("./auth", () => ({ currentOwnerId: async () => "o" }));
vi.mock("./repo", () => ({ skipJob: h.skipJob, notTakenBack: () => "" }));

vi.mock("./db", () => ({
  closeDb: async () => {},
  getDb: () => {
    const sql = (strings: TemplateStringsArray, ...values: unknown[]) => {
      const text = strings.join("?").trim();
      if (/^(select|update)/i.test(text)) {
        h.queries.push({ text, values });
        return Promise.resolve(/^select/i.test(text) ? h.rows : []);
      }
      return { fragment: text, values }; // nested fragment, e.g. the since-hours clause
    };
    return sql;
  },
}));
vi.mock("./settings", () => ({ getConfig: async () => ({}) }));
vi.mock("./filters", async (actual) => ({ ...(await actual<typeof import("./filters")>()), filterReason: (r: { title: string }) => (r.title.includes("Intern") ? "title word (intern)" : null) }));
vi.mock("./scraper/linkedin", () => ({
  fetchDetail: h.fetchDetail,
  politeDelay: async () => {},
  RateLimitedError: class RateLimitedError extends Error {},
}));

import { refilterJobs } from "./refilter";

const row = (id: number, o: Record<string, unknown>) => ({ id, source: "linkedin", external_id: String(id), url: "u", title: "Engineer", company: "c", description_text: null, seniority: null, posted_at: iso(day), scraped_at: iso(day), ...o });
const opts = { days: 30, sinceHours: 0, dry: false, open: true, checkLinkedin: true };

beforeEach(() => {
  h.queries.length = 0;
  h.skipJob.mockClear();
  h.fetchDetail.mockReset();
  h.fetchDetail.mockImplementation(async (id: string) => ({ closed: id === "3" }));
  h.rows = [row(1, { source: "remote", posted_at: iso(90 * day) }), row(2, { title: "Intern" }), row(3, {}), row(4, {})];
});

describe("refilterJobs", () => {
  it("takes off a list page, a course, an ad past its last day, and an old ad without a date", async () => {
    h.rows = [
      row(1, { source: "agentreach", title: "15 Node.js Developer jobs in Indonesia (Dec 2026)" }),
      row(2, { description_text: "Program Backend Golang membekali kamu pemahaman backend." }),
      row(3, { description_text: "Backend Engineer\n\nDeadline\n\n21 November 2025\n\nQuota" }),
      row(4, { posted_at: null, scraped_at: iso(40 * day) }),
      row(5, { description_text: "You can meet a tight deadline." }),
    ];
    const res = await refilterJobs({ ...opts, open: false }, () => {});
    expect(res.tally).toEqual({ "not a job posting": 2, "no longer accepting applications": 1, "too old": 1 });
    expect(res.unchanged).toBe(1);
  });

  it("tallies old, filtered and closed jobs and counts the rest as unchanged", async () => {
    const lines: string[] = [];
    const res = await refilterJobs(opts, (m) => lines.push(m));
    expect(res).toEqual({ checked: 4, tally: { "too old": 1, "title word": 1, "no longer accepting applications": 1 }, unchanged: 1 });
    expect(lines).toEqual(["Checking 2 LinkedIn postings…", `Skipped 3 of 4: ${JSON.stringify(res.tally)}`]);
    expect(h.skipJob).toHaveBeenCalledTimes(3);
  });

  it("keeps a job that the user added by hand, whatever the filters say", async () => {
    h.rows = [row(2, { title: "Intern", search_query: "Added by hand · from a recruiter" })];
    expect((await refilterJobs(opts, () => {})).unchanged).toBe(1);
  });

  it("does not let a starred job or one added by hand get too old", async () => {
    h.rows = [row(1, { posted_at: iso(90 * day), starred: 1 }), row(4, { posted_at: iso(90 * day), source: "manual" })];
    expect((await refilterJobs(opts, () => {})).unchanged).toBe(2);
  });

  it("keeps what it found when it is stopped halfway", async () => {
    let checks = 0;
    const reporter: Reporter = { runId: 1, node: () => ({ state() {}, progress() {}, count() {}, sub() {}, job() {}, error() {} }), checkStop: async () => { if (++checks > 9) throw new StopRequested(); }, flush: async () => {} };
    await expect(refilterJobs(opts, () => {}, reporter)).rejects.toBeInstanceOf(StopRequested);
    // Old, filtered, and the closed posting that was read before the stop.
    expect(h.skipJob).toHaveBeenCalledTimes(3);
  });

  it("runs no update query when dry", async () => {
    const lines: string[] = [];
    await refilterJobs({ ...opts, dry: true }, (m) => lines.push(m));
    expect(h.queries.some((q) => q.text.startsWith("update"))).toBe(false);
    expect(h.skipJob).not.toHaveBeenCalled();
    expect(lines.at(-1)).toMatch(/^Would skip 3 of 4:/);
  });

  it("restricts to the run when runId is given", async () => {
    await refilterJobs({ ...opts, runId: 7 }, () => {});
    const select = h.queries.find((q) => q.text.startsWith("select"))!;
    expect(select.values.some((v) => (v as { fragment?: string })?.fragment?.includes("hunt_run_id"))).toBe(true);
  });

  it("reports counts and a final state to the node", async () => {
    const node = { state: vi.fn(), progress: vi.fn(), count: vi.fn(), sub: vi.fn(), job: vi.fn(), error: vi.fn() };
    const reporter: Reporter = { runId: 1, node: () => node, checkStop: async () => {}, flush: async () => {} };
    await refilterJobs(opts, () => {}, reporter);
    expect(node.state).toHaveBeenNthCalledWith(1, "running");
    expect(node.count).toHaveBeenCalledWith("seen", 4);
    expect(node.count).toHaveBeenCalledWith("filtered", 1, "too old");
    expect(node.state).toHaveBeenLastCalledWith("done", undefined, { checked: 4, tally: expect.any(Object), unchanged: 1 });
  });

  it("sends one graph event per LinkedIn posting checked, so a long check does not look dead", async () => {
    const node = { state: vi.fn(), progress: vi.fn(), count: vi.fn(), sub: vi.fn(), job: vi.fn(), error: vi.fn() };
    const reporter: Reporter = { runId: 1, node: () => node, checkStop: async () => {}, flush: async () => {} };
    await refilterJobs(opts, () => {}, reporter);
    expect(node.progress.mock.calls.map((c) => c[0])).toEqual(["Checking 2 LinkedIn postings", "Checking LinkedIn postings 1/2", "Checking LinkedIn postings 2/2"]);
  });

  it("lets StopRequested propagate and writes nothing", async () => {
    const reporter: Reporter = { runId: 1, node: () => ({ state() {}, progress() {}, count() {}, sub() {}, job() {}, error() {} }), checkStop: async () => { throw new StopRequested(); }, flush: async () => {} };
    await expect(refilterJobs(opts, () => {}, reporter)).rejects.toBeInstanceOf(StopRequested);
    expect(h.queries.some((q) => q.text.startsWith("update"))).toBe(false);
    expect(h.skipJob).not.toHaveBeenCalled();
  });
});
