import { ACTIVE_STAGES, type JobRow } from "./types";

export type TurnJob = Pick<JobRow, "stage" | "waiting_on" | "interview_at" | "next_action_at" | "contact_name" | "contact_email">;

/** An interview stays on the list for an hour after it starts: someone who is late still needs the link. */
export const INTERVIEW_RUNS_MS = 60 * 60_000;

/**
 * Whose move is it on this application? "me" puts it on Hari ini; "them" keeps it out.
 * A value set by hand (or by the assistant) wins; otherwise these rules decide.
 */
export function waitingOn(job: TurnJob, now: Date = new Date()): "me" | "them" {
  if (job.waiting_on) return job.waiting_on;
  if (job.stage === "ready") return "me";
  if (!ACTIVE_STAGES.includes(job.stage)) return "them";
  if (job.interview_at && Date.parse(job.interview_at) + INTERVIEW_RUNS_MS >= now.getTime()) return "me";
  const due = !!job.next_action_at && Date.parse(job.next_action_at) <= now.getTime();
  if (!due) return "them";
  // A follow-up without anyone to write to is not a task you can do.
  if (job.stage === "applied") return job.contact_name || job.contact_email ? "me" : "them";
  return "me";
}
