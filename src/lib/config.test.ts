import { describe, expect, it } from "vitest";
import { automationConfigSchema, llmConfigSchema, searchConfigSchema } from "./config";
import { matchSchema } from "./types";

describe("config schemas", () => {
  it("fill sensible defaults so a fresh account works without setup", () => {
    const search = searchConfigSchema.parse({});
    expect(search.queries).toHaveLength(1);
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
    expect(automationConfigSchema.safeParse({ dailyApplyLimit: 0 }).success).toBe(false);
    expect(searchConfigSchema.safeParse({ maxPagesPerQuery: 11 }).success).toBe(false);
    expect(llmConfigSchema.safeParse({ lightweightApiBaseUrl: "not-a-url" }).success).toBe(false);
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
