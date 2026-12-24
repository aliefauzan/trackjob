import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  last: vi.fn(async (): Promise<{ state: string } | null> => null),
  check: vi.fn(),
  run: vi.fn(),
  hasKey: vi.fn(async () => false),
  search: {} as object,
  setConfig: vi.fn<(key: string, value: unknown) => Promise<void>>(async () => {}),
  assistant: "claude",
}));
vi.mock("./llm/assistants", () => ({ lastAssistantStatus: m.last, checkAssistant: m.check, runAssistant: m.run }));
vi.mock("./settings", async () => {
  const { configSchemas } = await vi.importActual<typeof import("./config")>("./config");
  return {
    getConfig: async (key: keyof typeof configSchemas) => configSchemas[key].parse(key === "llm" ? { assistant: m.assistant } : key === "search" ? m.search : {}),
    setConfig: m.setConfig,
    getProfile: async () => ({ cv: null }),
    hasLlmApiKey: m.hasKey,
  };
});
vi.mock("./repo", () => ({ listAnswers: async () => [] }));
vi.mock("./session-status", () => ({ readSessionStatus: () => ({}) }));

import { applySourcePreset, hasPastApplications, isDefaultQueries, setupSteps } from "./onboarding";
import { REMOTE_BOARDS, searchConfigSchema, type SearchConfig } from "./config";

const first = async () => (await setupSteps())[0];

beforeEach(() => {
  m.assistant = "claude";
  m.last.mockResolvedValue(null);
  m.hasKey.mockResolvedValue(false);
});

describe("setupSteps", () => {
  it("starts with the AI assistant and never calls it", async () => {
    m.assistant = "codex";
    expect(await first()).toMatchObject({ label: "Connect an AI assistant", done: false });
    expect(m.last).toHaveBeenCalledWith("codex");
    expect(m.check).not.toHaveBeenCalled();
    expect(m.run).not.toHaveBeenCalled();
  });

  it("is done when the assistant answered last time, or an API key is saved", async () => {
    m.last.mockResolvedValue({ state: "connected" });
    expect((await first()).done).toBe(true);
    m.last.mockResolvedValue({ state: "login" });
    expect((await first()).done).toBe(false);
    m.hasKey.mockResolvedValue(true);
    expect((await first()).done).toBe(true);
  });
});

it("the free preset brings back remote boards that were switched off one by one", async () => {
  m.search = { remoteBoards: { enabled: false, sources: [] } };
  const res = await applySourcePreset();
  expect(res.sources).toContain("Remote boards");
  expect((m.setConfig.mock.calls[0][1] as SearchConfig).remoteBoards).toMatchObject({ enabled: true, sources: [...REMOTE_BOARDS] });
});

it("a new account searches for nothing, and a picked job title counts as a choice", async () => {
  m.search = {};
  const step = async () => (await setupSteps()).find((s) => s.href.includes("keywords"))!.done;
  expect(searchConfigSchema.parse({}).queries).toEqual([]);
  expect(await step()).toBe(false);
  const example = { keywords: "Frontend Developer", location: "Worldwide", enabled: true, remoteOnly: true };
  expect(isDefaultQueries([example])).toBe(true);
  m.search = { queries: [{ ...example, location: "Jakarta", remoteOnly: false }] };
  expect(await step()).toBe(true);
});

it("a first rejection does not bring the start page back", () => {
  expect(hasPastApplications({ accepted: 0, rejected: 0, withdrawn: 0 })).toBe(false);
  expect(hasPastApplications({ accepted: 0, rejected: 1, withdrawn: 0 })).toBe(true);
});
