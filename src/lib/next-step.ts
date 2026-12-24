import { isApplyLost, isFollowUpNote, isOpen } from "./apply-runs";
import { noteText } from "./job-text";
import { interviewAhead, waitingOn } from "./turn";
import { ACTIVE_STAGES, type ApplyRun, type JobRow } from "./types";

export interface NextStep {
  tone: "plain" | "amber" | "red";
  title: string;
  detail: string | null;
  /** When it is or was due. */
  dueAt: string | null;
  /** The button that does it: the form in Chrome, a message, the interview material, or the apply queue. */
  action: "form" | "message" | "prep" | "queue" | null;
}

const DAY = 86_400_000;
const startOfDay = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);

/** The notes in Info. A closed job has no next step, so the last note, often why it ended, goes with them. */
export function infoNotes(job: Pick<JobRow, "stage" | "notes" | "next_action_note">): string | null {
  const last = ["accepted", "rejected", "withdrawn", "skipped"].includes(job.stage) && !isFollowUpNote(job.next_action_note) ? noteText(job.next_action_note) : null;
  return [last, noteText(job.notes)].filter(Boolean).join("\n") || null;
}

/** The strip under the header of a job: what happens next, and who has to do it. */
export function nextStep(job: JobRow, run: ApplyRun | undefined, now: Date = new Date()): NextStep | null {
  const note = noteText(job.next_action_note);
  const dueAt = job.next_action_at;

  if (["new", "shortlisted", "ready"].includes(job.stage)) {
    if (run && isOpen(run.status)) {
      if (isApplyLost(run, now)) return { tone: "amber", title: "Asistennya terputus", detail: "Sesinya ketutup sebelum lamaran ini beres.", dueAt: null, action: "queue" };
      if (run.status === "needs_you") return { tone: "amber", title: "Asisten butuh lo", detail: run.needs, dueAt: null, action: run.form_url ? "form" : "queue" };
      if (run.status === "ready") return { tone: "plain", title: "Tinggal lo klik kirim", detail: "Form sudah terisi di Chrome. Cek sebentar, lalu kirim.", dueAt: null, action: "form" };
      return { tone: "plain", title: "Lagi disiapin asisten", detail: "Nanti lo dikabari kalau sudah siap dikirim.", dueAt: null, action: "queue" };
    }
    if (job.stage === "ready") return { tone: "plain", title: job.todo ?? "Tinggal lo kirim", detail: note ?? "Buka form-nya, cek isinya, lalu kirim.", dueAt, action: job.url ? "form" : null };
    return job.todo || note ? { tone: "plain", title: job.todo ?? "Catatan", detail: note, dueAt, action: null } : null;
  }

  if (!ACTIVE_STAGES.includes(job.stage)) return null;
  if (waitingOn(job, now) === "them") {
    // A follow-up date that passed without anyone to write to is not late: see lib/turn.ts.
    const again = dueAt && Date.parse(dueAt) > now.getTime() ? dueAt : null;
    return job.todo || note || again ? { tone: "plain", title: job.todo ?? "Giliran mereka", detail: note, dueAt: again, action: null } : null;
  }

  const interview = job.interview_at ? Date.parse(job.interview_at) : null;
  if (interviewAhead(job, now)) {
    return { tone: "amber", title: job.todo ?? "Siapin interview", detail: note, dueAt: job.interview_at, action: "prep" };
  }
  const tone = dueAt && Date.parse(dueAt) <= now.getTime() ? "red" : "amber";
  if (interview != null && job.stage.startsWith("interview")) {
    // Calendar days, like "Telat 7 hari" on Hari ini.
    const days = Math.round((startOfDay(now.getTime()) - startOfDay(interview)) / DAY);
    const since = days < 1 ? "Interview-nya baru aja selesai." : `Sudah ${days} hari sejak interview dan belum ada kabar.`;
    return { tone, title: job.todo ?? "Tanya hasil interview", detail: since, dueAt, action: "message" };
  }
  if (job.stage === "offer") return { tone, title: job.todo ?? "Balas offer-nya", detail: note, dueAt, action: "message" };
  if (job.stage === "applied") return { tone, title: job.todo ?? "Follow-up lamaran ini", detail: note ?? "Belum ada balasan sampai hari ini.", dueAt, action: "message" };
  return { tone, title: job.todo ?? `Cek kabar dari ${job.company}`, detail: note, dueAt, action: job.todo ? null : "message" };
}
