import { isApplyLost, isOpen } from "./apply-rules";
import { noteText } from "./job-text";
import { interviewAhead, waitingOn } from "./turn";
import { ACTIVE_STAGES, INTERVIEW_STAGES, type ApplyRun, type JobRow, type Stage } from "./types";

/** What the Lamaran pages show per application. Pure rules; the pages format the dates. */

export const COLUMNS = [
  { key: "ready", label: "Siap dikirim", short: "Siap", stages: ["ready"], empty: "Belum ada. Pilih loker dulu, lalu klik Lamar." },
  { key: "waiting", label: "Nunggu balasan", short: "Nunggu", stages: ["applied"], empty: "Belum ada lamaran yang nunggu balasan." },
  { key: "active", label: "Tes dan interview", short: "Tes", stages: INTERVIEW_STAGES, empty: "Belum ada. Kalau dipanggil, geser kartunya ke sini." },
  { key: "offers", label: "Dapat offer", short: "Offer", stages: ["offer"], empty: "Belum ada. Offer pertama lo muncul di sini." },
] as const satisfies readonly { key: string; label: string; short: string; stages: readonly Stage[]; empty: string }[];
export type ColumnKey = (typeof COLUMNS)[number]["key"];

export const OPEN_STAGES: Stage[] = ["ready", ...ACTIVE_STAGES];
/** "skipped" belongs here only for jobs that were sent; the rest of the skipped jobs live under Loker. */
export const DONE_STAGES: Stage[] = ["accepted", "rejected", "withdrawn", "skipped"];
export const CHOICES: Stage[] = [...OPEN_STAGES, ...DONE_STAGES];

export const columnOf = (stage: Stage): ColumnKey | null => COLUMNS.find((c) => (c.stages as readonly Stage[]).includes(stage))?.key ?? null;

export type SendGroup = "ready" | "needs_you" | "working" | "none";
export const SEND_GROUPS: { key: SendGroup; label: string }[] = [
  { key: "ready", label: "Tinggal klik kirim" },
  { key: "needs_you", label: "Butuh lo" },
  { key: "working", label: "Lagi disiapin" },
  { key: "none", label: "Belum dikirim" },
];
/** Only an open run counts. A run that stopped or failed leaves the job to be prepared again. */
export function sendGroup(run: Pick<ApplyRun, "status"> | undefined): SendGroup {
  return run && isOpen(run.status) ? (run.status as SendGroup) : "none";
}

/** The form waits for the user: filled in, or nobody works on it. Not while the assistant works or needs something first. */
export const canSend = (run: ApplyRun | undefined, now: Date = new Date()): boolean => ["ready", "none"].includes(sendGroup(run)) || (!!run && isApplyLost(run, now));

/** First sentence of a free note, without the "[14 Des]" or "17 Des:" stamps. A stamp or a "|" further on starts a newer note. */
export function shortNote(note: string | null): string | null {
  const text = (noteText(note) ?? "").replace(/^(\[\d{1,2} \p{L}{3,9}\]\s*|\d{1,2} \p{L}{3,9}:\s*)+/u, "");
  return text.split(/\.\s|\n|\s\|\s|\s\[\d{1,2} \p{L}{3,9}\]/u)[0].replace(/\.$/, "").trim() || null;
}

export interface NextStep {
  text: string;
  /** Date to show after the text. `late` = that many days ago. */
  when: { iso: string; kind: "coming" | "check" } | { late: number } | null;
  /** The user has to act and time has passed or someone waits. */
  urgent: boolean;
}

const DAY = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** What happens next on this application, in one line. */
export function nextStep(job: JobRow, run: ApplyRun | undefined, now: Date = new Date()): NextStep {
  const mine = waitingOn(job, now) === "me";
  if (job.interview_at && interviewAhead(job, now)) {
    return { text: job.todo ?? "Interview", when: { iso: job.interview_at, kind: "coming" }, urgent: false };
  }
  if (job.stage === "ready") {
    const group = sendGroup(run);
    if (run && group === "ready") return { text: "Tinggal klik kirim", when: null, urgent: false };
    if (run && group === "needs_you") return { text: run.needs ?? "Asisten butuh lo", when: null, urgent: true };
    if (run && group === "working") return { text: isApplyLost(run, now) ? "Asisten terputus" : "Lagi disiapin asisten", when: null, urgent: false };
    return { text: job.todo ?? shortNote(job.next_action_note) ?? "Belum dikirim", when: null, urgent: false };
  }
  const at = job.next_action_at;
  const late = at && Date.parse(at) <= now.getTime() ? Math.round((startOfDay(now) - startOfDay(new Date(at))) / DAY) : null;
  // A follow-up that is due but has nobody to write to is not a task: see lib/turn.ts.
  // A task that is yours now does not get a "check again" date.
  const when: NextStep["when"] = !at ? null : late === null ? (mine ? null : { iso: at, kind: "check" }) : mine ? { late } : null;
  const own = job.todo ?? (job.stage === "applied" ? null : shortNote(job.next_action_note));
  const text = own ?? (job.stage === "applied" && mine ? "Follow-up" : job.stage === "offer" ? "Balas offer-nya" : mine ? "Tanya hasilnya" : "Nunggu kabar");
  return { text, when, urgent: mine };
}

/** Yours: what is filled in first, then the oldest date. */
export function sortMine(a: JobRow, b: JobRow, runs: Map<number, ApplyRun>): number {
  const rank = (j: JobRow) => (["ready", "needs_you"].includes(sendGroup(runs.get(j.id))) ? 0 : dateOf(j) ? 1 : 2);
  const dateOf = (j: JobRow) => (j.interview_at && Date.parse(j.interview_at) > Date.now() ? j.interview_at : j.next_action_at);
  return rank(a) - rank(b) || (dateOf(a) ?? "9").localeCompare(dateOf(b) ?? "9") || (b.score ?? 0) - (a.score ?? 0);
}

/** Theirs: furthest along first, then the last one sent. */
export function sortWaiting(a: JobRow, b: JobRow): number {
  return OPEN_STAGES.indexOf(b.stage) - OPEN_STAGES.indexOf(a.stage) || (b.applied_at ?? b.stage_updated_at).localeCompare(a.applied_at ?? a.stage_updated_at);
}

export function matchesSearch(job: Pick<JobRow, "title" | "company" | "location">, q: string): boolean {
  const text = `${job.company} ${job.title} ${job.location ?? ""}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => text.includes(w));
}
