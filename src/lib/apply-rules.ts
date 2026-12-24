import { addWorkingDays } from "./working-days";
import { ACTIVE_STAGES, INTERVIEW_STAGES, type ApplyRun, type ApplyStatus, type JobRow, type Stage } from "./types";

/** Rules for apply runs. No Node imports, so client components can use them too. */

export const ASSISTANT_LABEL: Record<ApplyRun["assistant"], string> = { claude: "Claude Code", codex: "Codex", antigravity: "Antigravity" };

/** Before the application goes out. */
const PRE_APPLY: Stage[] = ["new", "shortlisted", "ready"];

/** A job number from an address or the command line; null for anything that cannot be one. */
export function jobNumber(value: unknown): number | null {
  // "#199" is how `pnpm tj` prints it.
  const typed = typeof value === "string" ? value.trim().replace(/^#/, "") : "";
  const n = /^\d{1,10}$/.test(typed) ? Number(typed) : null;
  return n && n <= 2_147_483_647 ? n : null;
}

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
export function applyRefusal(
  job: Pick<JobRow, "id" | "stage">,
  latest: Pick<ApplyRun, "status" | "assistant" | "last_report_at"> | undefined,
  report: { assistant?: string; step?: string },
  now: Date = new Date(),
): string | null {
  if (job.stage === "skipped") return `Job #${job.id} is skipped: the user called it off. Stop working on it. To apply after all: pnpm tj stage ${job.id} shortlisted`;
  if (!PRE_APPLY.includes(job.stage)) return `Job #${job.id} is already at "${job.stage}". There is nothing to prepare.`;
  if (report.step === "read" || !latest) return null;
  if (isOpen(latest.status)) {
    const other = report.assistant && report.assistant !== latest.assistant && !isApplyLost(latest, now);
    return other ? `${latest.assistant} is working on job #${job.id} now. Stop working on it. Only when the user asks you to take over: report with --step read.` : null;
  }
  if (latest.status === "stopped") return `The run on job #${job.id} was stopped. Stop working on it. Only when the user asks to start again: report with --step read.`;
  return null;
}

/** The note a follow-up gets when the user wrote none. */
export const FOLLOW_UP_NOTE = "Follow-up kalau belum dibalas";

/** The default note, also the English one that older versions wrote. */
export const isFollowUpNote = (note: string | null) => !!note && [FOLLOW_UP_NOTE, "Follow up if there is no reply"].includes(note.trim());

type SentFields = Pick<JobRow, "stage" | "applied_at" | "next_action_note" | "waiting_on" | "todo"> & Partial<Pick<JobRow, "notes" | "next_action_at">>;

/**
 * What else changes on a job when it is sent, or when that turns out to be a mistake. Going back
 * takes the sent date and the follow-up off, or the job keeps counting as an application. The
 * task for sending it ("Rekam video dulu") is done once it is sent, and the note about sending it
 * ("klik Kirim di LinkedIn") goes to the notes: it is no longer the next step. A reply ends the follow-up and
 * "their turn", and the task of a test does not go along to the interview, nor does the last day for it.
 */
export function stagePatch(before: SentFields, to: Stage): Partial<JobRow> {
  if (PRE_APPLY.includes(to) && !PRE_APPLY.includes(before.stage) && (before.stage !== "skipped" || before.applied_at)) {
    return { applied_at: null, interview_at: null, next_action_at: null, next_action_note: isFollowUpNote(before.next_action_note) ? null : before.next_action_note, waiting_on: null, todo: null };
  }
  if (!ACTIVE_STAGES.includes(to) || before.stage === to) return {};
  if (PRE_APPLY.includes(before.stage)) {
    const note = isFollowUpNote(before.next_action_note) ? null : before.next_action_note;
    return {
      // "Closes on Friday": nothing to do on Friday any more.
      ...(before.next_action_at ? { next_action_at: null } : {}),
      ...(before.waiting_on || before.todo ? { waiting_on: null, todo: null } : {}),
      ...(note ? { next_action_note: null, notes: [before.notes, note].filter(Boolean).join("\n") } : {}),
    };
  }
  if (!ACTIVE_STAGES.includes(before.stage)) return {};
  return {
    // With a task of its own the date belongs to that task.
    ...(before.stage === "applied" && !before.todo ? { next_action_at: null, ...(isFollowUpNote(before.next_action_note) ? { next_action_note: null } : {}) } : {}),
    ...(INTERVIEW_STAGES.includes(before.stage) && before.todo ? { waiting_on: null, todo: null, ...(before.next_action_at ? { next_action_at: null } : {}) } : before.waiting_on === "them" ? { waiting_on: null } : {}),
  };
}

/** The label for a CV link when none is given. Another CV does not keep the name of the one before. */
export const cvLabelFor = (before: Pick<JobRow, "cv_doc_url" | "cv_doc_label">, url: string | null): string | null =>
  !before.cv_doc_url || before.cv_doc_url === url ? before.cv_doc_label : null;

/** The follow-up that TrackJob counted from the sent date moves along when that date is corrected. One that the user chose stays. */
export function movedFollowUp(before: Pick<JobRow, "stage" | "applied_at" | "next_action_at" | "next_action_note" | "todo">, appliedAt: string, days: number): Partial<JobRow> {
  if (before.stage !== "applied" || !before.applied_at || !before.next_action_at || before.todo || !isFollowUpNote(before.next_action_note)) return {};
  if (new Date(before.next_action_at).toDateString() !== addWorkingDays(new Date(before.applied_at), days).toDateString()) return {};
  return { next_action_at: addWorkingDays(new Date(appliedAt), days).toISOString() };
}

/** The notes with the salary the user asked for. A second time replaces the first. */
export function withSalary(notes: string | null, salary: string): string {
  const kept = (notes ?? "").split("\n").filter((l) => !l.startsWith("Salary asked: ")).join("\n").trim();
  return [kept, `Salary asked: ${salary.replace(/\s+/g, " ").trim()}`].filter(Boolean).join("\n");
}

/** The salary the user asks for among the form answers, never what they earn now or the currency. */
export function salaryAnswer(answers: ApplyRun["answers"]): string {
  const pay = answers.filter((a) => /gaji|salary|compensation|remuneration/i.test(a.question) && !/current|saat ini|sekarang|terakhir|previous|last drawn|currency|mata uang/i.test(a.question) && /\d/.test(a.answer));
  const asked = pay.find((a) => /expect|ekspektasi|harap|desired|minta|minimum/i.test(a.question)) ?? pay[0];
  return asked?.answer.replace(/\s+/g, " ").slice(0, 80) ?? "";
}

/**
 * When an application went out, from the day alone ("2026-12-17"): that day at the current time.
 * Null when it is no real day ("2026-02-31"), a slip in the year, or still to come. The server can
 * run in another time zone than the user, so a day that has started anywhere is fine.
 */
export function sentOnDay(day: string, now: Date = new Date()): Date | null {
  const [y, m, d] = (/^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim()) ?? []).slice(1).map(Number);
  if (!y || y < 2000 || day.trim() > new Date(now.getTime() + 14 * 3_600_000).toISOString().slice(0, 10)) return null;
  const at = new Date(y, m - 1, d, now.getHours(), now.getMinutes());
  if (at.getMonth() !== m - 1 || at.getDate() !== d) return null;
  return at > now ? now : at;
}
