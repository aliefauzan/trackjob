import { describe, expect, it } from "vitest";
import { automationConfigSchema, configSchemas, llmConfigSchema, mergeEdits, readConfig, searchConfigSchema, sourceLabel } from "./config";
import { matchSchema } from "./types";

describe("config schemas", () => {
  it("fill sensible defaults so a fresh account needs only its keywords", () => {
    const search = searchConfigSchema.parse({});
    expect(search.queries).toEqual([]);
    expect(search.maxJobAgeDays).toBe(7);
    expect(search.remoteBoards.sources).toEqual(["remotive", "remoteok", "himalayas", "weworkremotely"]);

    const automation = automationConfigSchema.parse({});
    expect(automation.enabled).toBe(false);
    expect(automation.shortlistMinScore).toBeLessThanOrEqual(automation.autoTailorMinScore);
    expect(automation.requestDelayMs).toBeGreaterThanOrEqual(1000);
  });

  it("migrates the legacy 'openai' provider name", () => {
    expect(llmConfigSchema.parse({ writingProvider: "openai" }).writingProvider).toBe("openai_compatible");
    expect(llmConfigSchema.parse({}).writingProvider).toBe("assistant");
  });

  it("defaults to Claude Code and reads settings saved before the assistant choice", () => {
    expect(llmConfigSchema.parse({})).toMatchObject({
      assistant: "claude",
      lightweightProvider: "assistant",
      codexCliPath: "codex",
      antigravityCliPath: "agy",
      assistantModels: { codex: { light: "", writing: "" }, antigravity: { light: "", writing: "" } },
    });
    expect(llmConfigSchema.parse({ lightweightProvider: "claude", writingProvider: "claude" })).toMatchObject({
      lightweightProvider: "assistant",
      writingProvider: "assistant",
    });
  });

  it("rejects out-of-range values instead of silently clamping", () => {
    expect(automationConfigSchema.safeParse({ followUpAfterDays: 0 }).success).toBe(false);
    expect(searchConfigSchema.safeParse({ maxPagesPerQuery: 11 }).success).toBe(false);
    expect(llmConfigSchema.safeParse({ lightweightApiBaseUrl: "not-a-url" }).success).toBe(false);
  });
});

it("names sources in the app's words", () => {
  expect(["linkedin", "agentreach", "linkedinpost", "manual", "kalibrr", "smartrecruiters"].map(sourceLabel)).toEqual(["LinkedIn", "Pencarian web", "Postingan LinkedIn", "Ditambah manual", "Kalibrr", "Smartrecruiters"]);
});

describe("readConfig", () => {
  it("keeps everything else when one stored value is no longer allowed", () => {
    const cfg = readConfig("search", {
      queries: [{ keywords: "Backend" }, { keywords: "" }, "x", { keywords: "DevOps", location: 7 }],
      maxPagesPerQuery: 99,
      excludeTitleKeywords: ["Senior", 5, "Lead"],
      postedWithinHours: null,
      extraSources: { kalibrr: true, agentReach: { enabled: true, limit: 500 }, ats: { companies: [{ ats: "workday", slug: "x" }, { ats: "lever", slug: "y" }] } },
    });
    expect(cfg.queries.map((q) => [q.keywords, q.location])).toEqual([["Backend", "Indonesia"], ["DevOps", "Indonesia"]]);
    expect(cfg.maxPagesPerQuery).toBe(3);
    expect(cfg.excludeTitleKeywords).toEqual(["Senior", "Lead"]);
    expect(cfg.extraSources).toMatchObject({ kalibrr: true, agentReach: { enabled: true, limit: 10 }, ats: { companies: [{ ats: "lever", slug: "y" }] } });
  });

  it("gives defaults for nothing, and for what is not an object", () => {
    for (const stored of [undefined, null, "x", 3, []]) expect(readConfig("automation", stored)).toEqual(configSchemas.automation.parse({}));
  });

  it("reads an emptied program path as the usual program", () => {
    expect(readConfig("llm", { cliPath: " ", codexCliPath: "" })).toMatchObject({ cliPath: "claude", codexCliPath: "codex" });
  });
});

describe("mergeEdits", () => {
  const base = searchConfigSchema.parse({ postedWithinHours: 6, excludeCompanies: ["A"] });
  it("keeps what another tab saved, and applies what this tab changed", () => {
    const other = { ...base, excludeCompanies: ["A", "B"], extraSources: { ...base.extraSources, kalibrr: true } };
    const mine = { ...base, postedWithin: "day" as const, postedWithinHours: undefined, extraSources: { ...base.extraSources, gigs: true } };
    const merged = searchConfigSchema.parse(mergeEdits(base, mine, other));
    expect(merged).toMatchObject({ excludeCompanies: ["A", "B"], postedWithin: "day", extraSources: { kalibrr: true, gigs: true } });
    expect(merged.postedWithinHours).toBeUndefined();
  });

  it("keeps what two tabs added to one list, and what either of them removed or switched off", () => {
    const query = (keywords: string, enabled = true) => ({ keywords, location: "Indonesia", enabled, remoteOnly: false });
    const start = { names: ["A", "B", "C"], queries: [query("Satu"), query("Dua"), query("Tiga")] };
    const other = { names: ["A", "B", "Lain"], queries: [query("Satu", false), query("Dua"), query("Empat")] };
    const mine = { names: ["B", "C", "Gw"], queries: [query("Satu"), query("Dua", false), query("Tiga"), query("Lima")] };
    expect(mergeEdits(start, mine, other)).toEqual({ names: ["B", "Gw", "Lain"], queries: [query("Satu", false), query("Dua", false), query("Lima"), query("Empat")] });
  });

  it("one keyword with and without \"Remote aja\" is two keywords", () => {
    const [office, remote, more] = [["Go", false], ["Go", true], ["Rust", false]].map(([keywords, remoteOnly]) => ({ keywords, location: "Indonesia", enabled: true, remoteOnly }));
    expect(mergeEdits([office], [office, more], [office, remote])).toEqual([office, more, remote]);
  });
});

describe("matchSchema (LLM scoring output)", () => {
  const valid = {
    score: 82,
    verdict: "good",
    summary: "Solid fit",
    matchedSkills: ["Swift"],
    missingSkills: ["Kotlin"],
    redFlags: [],
    seniorityFit: "fit",
    language: "en",
  };

  it("accepts a well-formed score", () => {
    expect(matchSchema.parse(valid)).toEqual(valid);
  });

  it("rejects scores outside 0-100 and unknown verdicts", () => {
    expect(matchSchema.safeParse({ ...valid, score: 101 }).success).toBe(false);
    expect(matchSchema.safeParse({ ...valid, score: 12.5 }).success).toBe(false);
    expect(matchSchema.safeParse({ ...valid, verdict: "amazing" }).success).toBe(false);
  });
});
