import { afterEach, describe, expect, it, vi } from "vitest";
import { remoteBoardsSchema } from "../config";
import { matchesKeywords, openToRegion, withinWindow } from "./remote";

describe("matchesKeywords", () => {
  const job = (title: string, tags: string[] = []) => ({ title, tags });

  it("matches on the distinctive word of a keyword, ignoring generic ones", () => {
    expect(matchesKeywords(job("Senior Flutter Developer"), ["Flutter Developer"])).toBe(true);
    expect(matchesKeywords(job("Software Developer"), ["Flutter Developer"])).toBe(false);
  });

  it("does not match when the keyword is only generic words", () => {
    expect(matchesKeywords(job("Developer"), ["Developer"])).toBe(false);
    expect(matchesKeywords(job("Junior Engineer"), ["Junior Engineer"])).toBe(false);
  });

  it("matches hyphenated and spaced variants of compound words", () => {
    expect(matchesKeywords(job("Full-Stack Engineer"), ["Fullstack Developer"])).toBe(true);
    expect(matchesKeywords(job("Full Stack Engineer"), ["Fullstack Developer"])).toBe(true);
  });

  it("looks at tags too", () => {
    expect(matchesKeywords(job("Data Analyst", ["python", "sql"]), ["Python"])).toBe(true);
  });

  it("keeps symbols in tech names", () => {
    expect(matchesKeywords(job("C++ Developer"), ["C++"])).toBe(true);
    expect(matchesKeywords(job("C# Developer"), ["C++"])).toBe(false);
  });
});

describe("openToRegion", () => {
  const cfg = remoteBoardsSchema.parse({});

  it("accepts postings without a restriction", () => {
    expect(openToRegion("", cfg)).toBe(true);
    expect(openToRegion("Remote", cfg)).toBe(true);
  });

  it("accepts regions that mention one of the configured keywords", () => {
    expect(openToRegion("Worldwide", cfg)).toBe(true);
    expect(openToRegion("asia / indonesia", cfg)).toBe(true);
    expect(openToRegion("UTC+7 to UTC+9", cfg)).toBe(true);
  });

  it("rejects regions that exclude the candidate", () => {
    expect(openToRegion("USA only", cfg)).toBe(false);
    expect(openToRegion("Europe", cfg)).toBe(false);
  });

  it("accepts everything when the filter is off", () => {
    expect(openToRegion("USA only", { ...cfg, regionFilter: false })).toBe(true);
  });
});

describe("withinWindow", () => {
  afterEach(() => vi.useRealTimers());

  it("accepts unknown dates and the 'any' window", () => {
    expect(withinWindow(null, "week")).toBe(true);
    expect(withinWindow("2000-01-01T00:00:00Z", "any")).toBe(true);
  });

  it("compares the posting date with the configured window", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-12T12:00:00Z"));
    expect(withinWindow("2026-10-09T12:00:00Z", "week")).toBe(true);
    expect(withinWindow("2026-10-02T12:00:00Z", "week")).toBe(false);
    expect(withinWindow("2026-10-12T10:00:00Z", "day")).toBe(true);
    expect(withinWindow("2026-10-10T10:00:00Z", "day")).toBe(false);
    expect(withinWindow("2026-09-20T10:00:00Z", "month")).toBe(true);
  });
});

describe("withinWindow with a bad date", () => {
  it("keeps a job whose date cannot be read", async () => {
    const { withinWindow } = await import("./remote");
    expect(withinWindow("not a date", "day")).toBe(true);
  });
});
