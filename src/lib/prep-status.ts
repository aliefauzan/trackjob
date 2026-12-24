import { interviewAhead } from "./turn";
import type { JobRow } from "./types";

export type PrepJob = Pick<JobRow, "stage" | "interview_at" | "next_action_at" | "todo"> & Partial<Pick<JobRow, "waiting_on">>;
export interface PrepStatus {
  text: string;
  tone: "late" | "soon" | "plain";
}

const DAY = 86_400_000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/**
 * One line under an application on /prep: the coming interview first, then what the user has to do,
 * then what is late, then what they are waiting for.
 */
export function prepStatus(job: PrepJob, now: Date): PrepStatus {
  const days = (iso: string) => Math.round((midnight(new Date(iso)) - midnight(now)) / DAY);
  const at = job.interview_at ? Date.parse(job.interview_at) : null;
  // The same rule as Hari ini: an interview that started less than an hour ago is not over.
  if (at != null && interviewAhead(job, now)) {
    const d = days(job.interview_at!);
    const clock = new Date(at).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
    const day = d === 0 ? "hari ini" : d === 1 ? "besok" : new Date(at).toLocaleDateString("id-ID", { day: "numeric", month: "short" });
    return { text: `Interview ${day} ${clock}`, tone: d <= 3 ? "soon" : "plain" };
  }
  if (job.todo) return { text: job.todo, tone: "plain" };
  // A date set for the interview itself is not a missed task once the interview is over.
  if (at != null && (!job.next_action_at || Date.parse(job.next_action_at) <= at)) return { text: `Interview terakhir ${new Date(at).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}`, tone: "plain" };
  // Set to "their turn" by hand: nothing is late for the user, as on Hari ini.
  if (job.next_action_at && job.waiting_on !== "them") {
    const late = -days(job.next_action_at);
    if (late > 0) return { text: `Telat ${late} hari`, tone: "late" };
    if (late === 0) return { text: "Jatuh tempo hari ini", tone: "soon" };
  }
  return { text: job.stage === "screening" ? "Berkas lagi diperiksa" : job.stage === "offer" ? "Nunggu keputusan lo" : "Nunggu kabar", tone: "plain" };
}

/** Coming interviews first, soonest first; everything else keeps its order. */
export function byInterview<T extends PrepJob>(jobs: T[], now: Date): T[] {
  const at = (j: T) => (j.interview_at && interviewAhead(j, now) ? Date.parse(j.interview_at) : Number.MAX_SAFE_INTEGER);
  return [...jobs].sort((a, b) => at(a) - at(b));
}
