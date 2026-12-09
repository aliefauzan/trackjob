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
  if (/401|authenticat|not logged in|loggedIn/i.test(e)) {
    return "the Claude CLI is not logged in. Run `claude auth login` in a terminal, then try again.";
  }
  if (/ENOENT|not found/i.test(e) && /claude/i.test(e)) return "the Claude CLI was not found. Install it, or set its path in Settings → AI models.";
  return e ? e.slice(0, 300) : "no reason was recorded. See Activity.";
}
