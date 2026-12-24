import { describe, expect, it } from "vitest";
import { failureReason } from "./task-failure";

describe("failureReason", () => {
  it("keeps the old text for Claude", () => {
    const text = "the Claude CLI is not logged in. Run `claude auth login` in a terminal, then try again.";
    expect(failureReason("Claude error (success): Failed to authenticate")).toBe(text);
    expect(failureReason("All 79 scoring calls failed: Claude error: Not logged in")).toBe(text);
    expect(failureReason("Failed to authenticate. API Error: 401")).toBe(text);
    expect(failureReason('Claude CLI not found ("claude"). Install…')).toBe("the Claude CLI was not found. Install it, or set its path in Settings → AI models.");
  });

  it("names the assistant that failed", () => {
    expect(failureReason("Codex error: your refresh token was revoked")).toBe("the Codex CLI is not logged in. Run `codex login` in a terminal, then try again.");
    expect(failureReason('All 3 scoring calls failed: Codex CLI not found ("codex"). Install…')).toContain("npm install -g @openai/codex");
    expect(failureReason("Antigravity error: authentication required")).toContain("`agy`");
  });

  it("does not blame an assistant for a refused API key", () => {
    expect(failureReason("AI API error 401: Incorrect API key provided")).toBe("the AI API refused the key. Check it in Settings → AI models.");
    expect(failureReason("API error 401: bad key")).toContain("refused the key");
  });

  it("passes other errors on", () => {
    expect(failureReason("Codex CLI timed out after 120s")).toBe("Codex CLI timed out after 120s");
    expect(failureReason(null)).toContain("no reason was recorded");
  });
});
