import { describe, expect, it, vi } from "vitest";

vi.mock("@next/env", () => ({ default: { loadEnvConfig: () => {} } }));
vi.mock("../lib/db", () => ({ getDb: vi.fn(), closeDb: vi.fn() }));
const m = vi.hoisted(() => ({
  scrape: vi.fn(),
  acquireRun: vi.fn(async () => ({ id: 12 })),
  finishRun: vi.fn(async () => {}),
  stopReason: vi.fn(async (): Promise<"user" | "taken_over" | null> => "user"),
}));
vi.mock("../lib/pipeline", () => ({
  scrape: m.scrape,
  emptyScrapeStats: () => ({ seen: 0, inserted: 0, filtered: 0, duplicates: 0, errors: 0, known: 0, dropped: 0, reasons: {} }),
}));
vi.mock("../lib/hunt/store", () => ({ acquireRun: m.acquireRun, finishRun: m.finishRun, appendEvents: vi.fn(async () => {}), stopReason: m.stopReason, RunBusyError: class extends Error {} }));
vi.mock("../lib/settings", () => ({ getConfig: vi.fn() }));
vi.mock("../lib/auth", () => ({ currentOwnerId: async () => "owner-1", runAsOwner: vi.fn() }));

describe("scrape parseArgs", async () => {
  const { parseArgs } = await import("./scrape");

  it("reads hour windows and sources", () => {
    expect(parseArgs(["--within", "6h"])).toMatchObject({ search: { postedWithinHours: 6, postedWithin: "day" } });
    expect(parseArgs(["--no-linkedin", "--threads", "--kw", "Golang, iOS"])).toMatchObject({ skipLinkedin: true, extra: { threads: true, keywords: ["Golang", "iOS"] } });
    expect(parseArgs(["--q", "Golang@Indonesia"]).search?.queries).toEqual([{ keywords: "Golang", location: "Indonesia", enabled: true, remoteOnly: false }]);
  });

  it("limits the other sources with --only", () => {
    expect(parseArgs(["--only", "threads"])).toMatchObject({ skipLinkedin: true, extra: { threads: true, only: ["threads"] } });
    expect(() => parseArgs(["--only", "facebook"])).toThrow("--only takes");
  });

  it("rejects unknown flags", () => {
    expect(() => parseArgs(["--nope"])).toThrow("Unknown flag");
    // pnpm passes the "--" on.
    expect(parseArgs(["--", "--linkedin"]).linkedinOnly).toBe(true);
  });
});

describe("scrapeAsRun", async () => {
  const { scrapeAsRun } = await import("./scrape");
  type Stats = { seen: number; inserted: number };

  it("a stopped scrape still prints the Done summary of what was saved", async () => {
    m.scrape.mockImplementation(async (_log: unknown, _o: unknown, r: { checkStop: () => Promise<void> }, stats: Stats) => {
      stats.seen = 4;
      stats.inserted = 2;
      await r.checkStop(); // Stop was pressed on the Hunt page
      stats.inserted = 99;
      return stats;
    });
    const lines: string[] = [];
    await scrapeAsRun(["--within", "day"], () => {}, (l) => lines.push(l));
    expect(lines).toEqual([
      "STOPPED 12 by user from the Hunt page",
      `Done: ${JSON.stringify({ seen: 4, inserted: 2, filtered: 0, duplicates: 0, errors: 0, known: 0, dropped: 0, reasons: {} })}`,
    ]);
    expect(m.finishRun).toHaveBeenCalledWith(12, "stopped", {});
  });

  it("a finished scrape prints Done with the totals, as before", async () => {
    m.stopReason.mockResolvedValue(null);
    m.scrape.mockImplementation(async (_l: unknown, _o: unknown, _r: unknown, stats: Stats) => {
      stats.seen = 1;
      return stats;
    });
    const lines: string[] = [];
    await scrapeAsRun([], () => {}, (l) => lines.push(l));
    expect(lines).toEqual([`Done: ${JSON.stringify({ seen: 1, inserted: 0, filtered: 0, duplicates: 0, errors: 0, known: 0, dropped: 0, reasons: {} })}`]);
  });
});
