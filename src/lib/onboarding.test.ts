import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  last: vi.fn(async (): Promise<{ state: string } | null> => null),
  check: vi.fn(),
  run: vi.fn(),
  hasKey: vi.fn(async () => false),
  assistant: "claude",
}));
vi.mock("./llm/assistants", () => ({ lastAssistantStatus: m.last, checkAssistant: m.check, runAssistant: m.run }));
vi.mock("./settings", async () => {
  const { configSchemas } = await vi.importActual<typeof import("./config")>("./config");
  return {
    getConfig: async (key: keyof typeof configSchemas) => configSchemas[key].parse(key === "llm" ? { assistant: m.assistant } : {}),
    getProfile: async () => ({ cv: null }),
    hasLlmApiKey: m.hasKey,
  };
});
vi.mock("./repo", () => ({ listAnswers: async () => [] }));
vi.mock("./session-status", () => ({ readSessionStatus: () => ({}) }));

import { setupSteps } from "./onboarding";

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
