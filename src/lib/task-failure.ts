import { ASSISTANTS } from "./llm/assistant-info";
import { isLoginError } from "./llm/cli";
import type { TaskRow } from "./types";

/** True when a task ended with an error, or finished with every item failed (e.g. "scored 0 · failed 79"). */
export function taskFailed(task: Pick<TaskRow, "status" | "result">): boolean {
  if (task.status === "failed") return true;
  if (task.status !== "done" || !task.result) return false;
  try {
    const r = JSON.parse(task.result) as { failed?: number; scored?: number };
    return (r.failed ?? 0) > 0 && (r.scored ?? 0) === 0;
  } catch {
    return false;
  }
}

/** A plain-language reason for a failed task, with the fix when we know it. */
export function failureReason(error: string | null | undefined): string {
  const e = (error ?? "").replace(/Claude error \(success\)/g, "Claude error");
  // Tasks keep only text, and assistant errors carry the name: "Codex error: …", "Codex CLI not found …".
  const named = Object.values(ASSISTANTS).find((a) => new RegExp(`\\b${a.short} (error|CLI)\\b`).test(e));
  if (!named && /\bAPI error 401\b/.test(e)) return "the AI API refused the key. Check it in Settings → AI models.";
  const { id, short, loginCommand, installHint } = named ?? ASSISTANTS.claude;
  if (isLoginError(e) || /loggedIn/i.test(e)) {
    return `the ${short} CLI is not logged in. Run \`${loginCommand}\` in a terminal, then try again.`;
  }
  if (/ENOENT|not found/i.test(e) && (named || /claude/i.test(e))) {
    return id === "claude"
      ? "the Claude CLI was not found. Install it, or set its path in Settings → AI models."
      : `the ${short} CLI was not found. Install it (${installHint}), then try again.`;
  }
  return e ? e.slice(0, 300) : "no reason was recorded. See Activity.";
}
