import type { AssistantId } from "../config";

/** Names and commands of each assistant. No Node imports, so client components can use it too. */
export interface AssistantInfo {
  id: AssistantId;
  label: string;
  short: string;
  vendor: string;
  loginCommand: string;
  installHint: string;
}

export const ASSISTANTS: Record<AssistantId, AssistantInfo> = {
  claude: { id: "claude", label: "Claude Code", short: "Claude", vendor: "Anthropic", loginCommand: "claude auth login", installHint: "npm install -g @anthropic-ai/claude-code" },
  codex: { id: "codex", label: "Codex", short: "Codex", vendor: "OpenAI", loginCommand: "codex login", installHint: "npm install -g @openai/codex" },
  antigravity: { id: "antigravity", label: "Antigravity", short: "Antigravity", vendor: "Google", loginCommand: "agy", installHint: "https://antigravity.google/docs/cli" },
};

/**
 * Does this text say that the login is missing, expired or revoked? Use it on the CLI's own error
 * text, or to word a message. To decide what to do next, use `AssistantError.kind`.
 */
export function isLoginError(message: string): boolean {
  return /\b401\b|authenticat|not logged in|logged out|revoked|sign in again/i.test(message);
}
