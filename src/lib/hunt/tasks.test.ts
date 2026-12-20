import { describe, expect, it, vi } from "vitest";

vi.mock("../pipeline", () => ({ scrape: vi.fn(), scoreJobs: vi.fn(), runPipeline: vi.fn() }));
vi.mock("../refilter", () => ({ refilterJobs: vi.fn() }));
vi.mock("../enrich", () => ({ enrichLinkedin: vi.fn(), enrichAds: vi.fn() }));
vi.mock("./store", () => ({ acquireRun: vi.fn(), finishRun: vi.fn(), listRuns: vi.fn(), appendEvents: vi.fn(), isStopRequested: vi.fn() }));
vi.mock("../auth", () => ({ currentOwnerId: async () => "owner-1" }));
vi.mock("../db", () => ({ getDb: vi.fn() }));

import { signinLineState, sourceScrapeArgs } from "./tasks";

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
