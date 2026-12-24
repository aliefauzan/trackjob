import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/assistant-actions", () => ({ assistantStatuses: vi.fn(), testAssistant: vi.fn() }));

import type { AssistantId } from "@/lib/config";
import type { AssistantStatus } from "@/lib/llm/assistants";
import { AssistantCard } from "./assistant-picker";

const card = (id: AssistantId, state: AssistantStatus["state"] | null, over: Partial<Parameters<typeof AssistantCard>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(AssistantCard, { id, status: state && { state, detail: "DETAIL", at: "" }, selected: false, checking: false, blocked: false, onSelect() {}, onCheck() {}, ...over }),
  );

describe("AssistantCard", () => {
  it("says what the state is and what to type in Terminal", () => {
    expect(card("claude", "connected")).toContain("Terhubung");
    expect(card("claude", "connected")).not.toContain("Salin");
    expect(card("codex", null)).toContain("Belum dicek");
    expect(card("codex", null)).toContain("Cek koneksi");
    const login = card("codex", "login");
    expect(login).toContain("Perlu login");
    expect(login).toContain("codex login");
    expect(login).toContain("Salin");
    const missing = card("codex", "missing");
    expect(missing).toContain("Belum dipasang");
    expect(missing).toContain("npm install -g @openai/codex");
    expect(card("codex", "error")).toContain("DETAIL");
  });

  it("links to the install page when there is no install command", () => {
    const html = card("antigravity", "missing");
    expect(html).toContain('href="https://antigravity.google/docs/cli"');
    expect(html).not.toContain("Salin");
  });

  it("warns that Antigravity cannot do background work yet", () => {
    expect(card("antigravity", null, { blocked: true })).toContain("API key");
    expect(card("antigravity", "error", { blocked: true })).not.toContain("DETAIL");
    expect(card("antigravity", null)).not.toContain("API key");
  });
});
