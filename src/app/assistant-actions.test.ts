import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  owner: vi.fn(async () => "owner-1"),
  check: vi.fn(async () => ({ state: "connected", detail: "", at: "now" })),
  last: vi.fn(async (id: string) => (id === "codex" ? { state: "login", detail: "", at: "then" } : null)),
}));
vi.mock("@/lib/auth", () => ({ currentOwnerId: m.owner }));
vi.mock("@/lib/llm/assistants", () => ({ checkAssistant: m.check, lastAssistantStatus: m.last, antigravityAllowed: () => false }));

import { assistantStatuses, testAssistant } from "./assistant-actions";

beforeEach(() => void m.owner.mockResolvedValue("owner-1"));

describe("assistant actions", () => {
  it("shows the stored states without calling an assistant", async () => {
    expect(await assistantStatuses()).toEqual({ statuses: { claude: null, codex: { state: "login", detail: "", at: "then" }, antigravity: null }, antigravityAllowed: false });
    expect(m.check).not.toHaveBeenCalled();
  });

  it("checks one assistant on request", async () => {
    expect(await testAssistant("codex")).toMatchObject({ state: "connected" });
    expect(m.check).toHaveBeenCalledWith("codex");
  });

  it("runs nothing for an unknown name or without a signed-in user", async () => {
    await expect(testAssistant("rm -rf" as never)).rejects.toThrow();
    m.owner.mockRejectedValue(new Error("Authentication required"));
    await expect(testAssistant("codex")).rejects.toThrow("Authentication required");
    await expect(assistantStatuses()).rejects.toThrow("Authentication required");
    expect(m.check).not.toHaveBeenCalled();
  });
});
