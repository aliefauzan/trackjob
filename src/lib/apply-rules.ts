import { ACTIVE_STAGES, type ApplyRun, type ApplyStatus, type ApplyStep, type JobRow, type Stage } from "./types";

/** Rules for apply runs. No Node imports, so client components can use them too. */

export const ASSISTANT_LABEL: Record<ApplyRun["assistant"], string> = { claude: "Claude Code", codex: "Codex", antigravity: "Antigravity" };

/** What the user pastes into the assistant. The job-apply skill answers to it. */
export const applyCommand = (jobId: number) => `Lamar loker TrackJob nomor ${jobId}`;

/** An open run with no report for this long has lost its assistant session. */
export const APPLY_LOST_MS = 30 * 60_000;

export const isOpen = (status: ApplyStatus) => status === "working" || status === "needs_you" || status === "ready";

/** Only "working" goes stale: "needs_you" and "ready" wait for the user, for as long as it takes. */
export function isApplyLost(run: Pick<ApplyRun, "status" | "last_report_at">, now: Date = new Date()): boolean {
  return run.status === "working" && now.getTime() - Date.parse(run.last_report_at) > APPLY_LOST_MS;
}

/**
 * What a stage change means for the job's open run. null = leave it open: the job is still being
 * prepared. Any later stage means the application went out; anything else means it was called off.
 */
export function runStatusForStage(stage: Stage): "sent" | "stopped" | null {
  if (stage === "ready") return null;
  return ACTIVE_STAGES.includes(stage) || stage === "accepted" ? "sent" : "stopped";
}

/**
 * Why the assistant may not report on this job now, or null when it may. A session keeps running
 * after the user presses "Berhenti" or "Nggak jadi", so its next report must not reopen the job.
 */
export function applyRefusal(job: Pick<JobRow, "id" | "stage">, latest: Pick<ApplyRun, "status"> | undefined, step: ApplyStep | undefined): string | null {
  if (latest && isOpen(latest.status)) return null;
  if (job.stage === "skipped") return `Job #${job.id} is skipped: the user called it off. Stop working on it. To apply after all: pnpm tj stage ${job.id} shortlisted`;
  if (!["new", "shortlisted", "ready"].includes(job.stage)) return `Job #${job.id} is already at "${job.stage}". There is nothing to prepare.`;
  if (latest?.status === "stopped" && step && step !== "read") return `The run on job #${job.id} was stopped. Stop working on it. Only when the user asks to start again: report with --step read.`;
  return null;
}
