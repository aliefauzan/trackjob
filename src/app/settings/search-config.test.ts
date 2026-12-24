import { describe, expect, it } from "vitest";
import { searchConfigSchema } from "@/lib/config";
import { firecrawlOn, isWeakQuery, parseBoard, placeLabel, queryKey, remoteBoardOn, searchProblem, setRemoteBoard, setWeb, webOn } from "./search-config";

const base = searchConfigSchema.parse({ queries: [{ keywords: "Akuntan" }] });

describe("remote boards", () => {
  it("turns the master switch off with the last board", () => {
    let c = base;
    for (const b of base.remoteBoards.sources) c = setRemoteBoard(c, b, false);
    expect(c.remoteBoards).toMatchObject({ enabled: false, sources: [] });
    expect(searchConfigSchema.parse(c)).toEqual(c);
  });
  it("switching one on while the master is off lights only that one", () => {
    const off = { ...base, remoteBoards: { ...base.remoteBoards, enabled: false } };
    const c = setRemoteBoard(off, "remoteok", true);
    expect(c.remoteBoards).toMatchObject({ enabled: true, sources: ["remoteok"] });
    expect(remoteBoardOn(c, "himalayas")).toBe(false);
  });
});

describe("web search and Threads", () => {
  it("do not switch each other on", () => {
    expect(webOn(base, "web")).toBe(false); // web defaults to true, but the master switch is off
    const c = setWeb(base, "threads", true);
    expect(webOn(c, "threads")).toBe(true);
    expect(webOn(c, "web")).toBe(false);
  });
  it("turn the master switch off together", () => {
    const c = setWeb(setWeb(setWeb(base, "web", true), "threads", false), "web", false);
    expect(c.extraSources.agentReach.enabled).toBe(false);
  });
});

it("knows when Firecrawl can spend credits", () => {
  expect(firecrawlOn(base)).toBe(false);
  const f = base.extraSources.firecrawl;
  expect(firecrawlOn({ ...base, extraSources: { ...base.extraSources, firecrawl: { ...f, webQueries: ["site:x.id"] } } })).toBe(true);
});

it("marks a query as weak only after 8 ratings without a match and a low average", () => {
  expect(isWeakQuery({ scored: 8, good: 0, avgScore: 34 })).toBe(true);
  expect(isWeakQuery({ scored: 7, good: 0, avgScore: 10 })).toBe(false);
  expect(isWeakQuery({ scored: 20, good: 1, avgScore: 10 })).toBe(false);
  expect(isWeakQuery({ scored: 20, good: 0, avgScore: 35 })).toBe(false);
});

it("names queries like the scraper does, and places like people do", () => {
  const q = { keywords: "Backend Engineer", location: "Worldwide", enabled: true, remoteOnly: true };
  expect(queryKey(q)).toBe("Backend Engineer @ Worldwide (remote)");
  expect(placeLabel(q)).toBe("Seluruh dunia, remote");
  expect(placeLabel({ location: "Bali", remoteOnly: false })).toBe("Bali");
});

describe("parseBoard", () => {
  it.each([
    ["https://job-boards.greenhouse.io/stripe", "ashby", { ats: "greenhouse", slug: "stripe" }],
    ["jobs.lever.co/palantir?team=x", "greenhouse", { ats: "lever", slug: "palantir" }],
    ["https://jobs.ashbyhq.com/openai/123", "greenhouse", { ats: "ashby", slug: "openai" }],
    [" canonical ", "greenhouse", { ats: "greenhouse", slug: "canonical" }],
  ] as const)("reads %s", (input, kind, out) => expect(parseBoard(input, kind)).toEqual(out));
  it.each(["", "https://example.com/careers", "two words", "https://greenhouse.io.evil.com/x"])("refuses %j", (input) => expect(parseBoard(input, "lever")).toBeNull());
});

it("spots an empty keyword before the server does", () => {
  expect(searchProblem(base)).toBeNull();
  expect(searchProblem({ ...base, queries: [...base.queries, { keywords: " ", location: "", enabled: true, remoteOnly: false }] })).toBe("Kata kunci nomor 2 masih kosong");
});
