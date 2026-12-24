import { ACTIVE_STAGES, type JobRow } from "./types";

export type TurnJob = Pick<JobRow, "stage" | "waiting_on" | "interview_at" | "next_action_at" | "contact_name" | "contact_email">;

/** An interview stays on the list for an hour after it starts: someone who is late still needs the link. */
export const INTERVIEW_RUNS_MS = 60 * 60_000;

/** The interview is still to come or runs now. With an offer in hand there is none left to prepare. */
export const interviewAhead = (job: Pick<JobRow, "stage" | "interview_at">, now: Date): boolean =>
  !!job.interview_at && ACTIVE_STAGES.includes(job.stage) && job.stage !== "offer" && Date.parse(job.interview_at) + INTERVIEW_RUNS_MS >= now.getTime();

/**
 * Whose move is it on this application? "me" puts it on Hari ini; "them" keeps it out.
 * An interview still to come is always mine: "their turn" from before the invitation must not hide it.
 * Otherwise a value set by hand (or by the assistant) wins, and then these rules decide.
 */
export function waitingOn(job: TurnJob, now: Date = new Date()): "me" | "them" {
  if (interviewAhead(job, now)) return "me";
  if (job.waiting_on) return job.waiting_on;
  // An offer waits for an answer from the user.
  if (job.stage === "ready" || job.stage === "offer") return "me";
  if (!ACTIVE_STAGES.includes(job.stage)) return "them";
  const due = !!job.next_action_at && Date.parse(job.next_action_at) <= now.getTime();
  if (!due) return "them";
  // A follow-up without anyone to write to is not a task you can do.
  if (job.stage === "applied") return job.contact_name || job.contact_email ? "me" : "them";
  return "me";
}
