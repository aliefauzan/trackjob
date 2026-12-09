import { describe, expect, it, vi } from "vitest";

vi.mock("@next/env", () => ({ default: { loadEnvConfig: () => {} } }));
vi.mock("../lib/db", () => ({ getDb: vi.fn(), closeDb: vi.fn() }));
vi.mock("../lib/pipeline", () => ({ scrape: vi.fn() }));
vi.mock("../lib/auth", () => ({ runAsOwner: vi.fn() }));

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
  });
});
