import { canSend } from "./applications";
import { isOpen } from "./apply-rules";
import { interviewAhead, waitingOn } from "./turn";
import type { ApplyRun, JobRow } from "./types";

export interface TodayTask {
  /** Every job this card covers: same company, same task. */
  jobs: JobRow[];
  title: string;
  /** What to do or why, one line. */
  detail: string;
  /** When it was or is due; null = no date. */
  dueAt: string | null;
  action: { label: string; href: string; external?: boolean };
  /** The assistant cannot go on without the user: this one is not ready to send yet. */
  stuck?: boolean;
  /** `dueAt` is when an interview starts. */
  interview?: boolean;
}

/** The same tasks per job, for `tj due`: what the user follows up, sends, or has to do for the assistant. */
export function yourTurn(jobs: JobRow[], runs: Map<number, ApplyRun>, now: Date = new Date()): { followUps: JobRow[]; ready: JobRow[]; stuck: JobRow[] } {
  const mine = jobs.filter((j) => waitingOn(j, now) === "me");
  const ready = mine.filter((j) => j.stage === "ready");
  return {
    followUps: mine.filter((j) => j.stage !== "ready" && !interviewAhead(j, now)).sort((a, b) => (a.next_action_at ?? "9").localeCompare(b.next_action_at ?? "9")),
    ready: ready.filter((j) => canSend(runs.get(j.id), now)),
    stuck: ready.filter((j) => runs.get(j.id)?.status === "needs_you"),
  };
}

const isHttp = (u: string | null) => !!u && /^https?:\/\//i.test(u);

/**
 * The cards on Hari ini: only what the user can do now. Applications that are ready to send are
 * one card together, because they have their own page. When the assistant is stuck, the card says
 * what it needs; while it works, there is nothing to do.
 */
export function todayTasks(jobs: JobRow[], runs: Map<number, ApplyRun>, now: Date = new Date()): TodayTask[] {
  const openRun = (job: JobRow) => {
    const run = job.stage === "ready" ? runs.get(job.id) : undefined;
    return run && isOpen(run.status) ? run : undefined;
  };
  const mine = jobs.filter((j) => waitingOn(j, now) === "me");
  const ready = mine.filter((j) => j.stage === "ready" && canSend(runs.get(j.id), now));
  const groups = new Map<string, TodayTask>();

  for (const job of mine) {
    const stuck = openRun(job)?.status === "needs_you" ? openRun(job) : undefined;
    if (job.stage === "ready" && !stuck) continue;
    const coming = interviewAhead(job, now);
    const base = stuck
      ? { title: stuck.needs ?? "Asisten butuh lo", detail: `Lamaran ${job.company}, ${job.title}`, action: { label: "Lanjutin lamaran", href: `/lamaran/kirim?job=${job.id}` } }
      : coming
      ? { title: `Siapin interview ${job.company}`, detail: job.title, action: { label: "Buka bahan interview", href: `/jobs/${job.id}?tab=prep` } }
      : job.stage === "offer"
        ? { title: `Balas offer dari ${job.company}`, detail: job.title, action: { label: "Tulis pesan", href: `/jobs/${job.id}?tab=messages` } }
      : job.stage === "applied"
        ? { title: `Follow-up ke ${job.company}`, detail: "Belum ada balasan sampai hari ini.", action: { label: "Tulis pesan", href: `/jobs/${job.id}?tab=messages` } }
        : job.interview_at && job.stage.startsWith("interview")
          ? { title: `Tanya hasil interview ke ${job.company}`, detail: job.title, action: { label: "Tulis pesan", href: `/jobs/${job.id}?tab=messages` } }
          : { title: `Cek kabar dari ${job.company}`, detail: job.title, action: { label: "Buka lamaran", href: `/jobs/${job.id}` } };
    const todo = stuck ? null : job.todo;
    const title = todo ?? base.title;
    // A date still to come is when to check again, not when this task is due: it is yours now.
    const date = job.next_action_at ?? job.interview_at;
    const dueAt = stuck ? null : coming ? job.interview_at : date && Date.parse(date) <= now.getTime() ? date : null;
    const key = `${job.company.toLowerCase()}|${title.toLowerCase()}`;
    const same = groups.get(key);
    if (same) {
      same.jobs.push(job);
      if (dueAt && (!same.dueAt || dueAt < same.dueAt)) same.dueAt = dueAt;
      same.detail = `${same.jobs.length} posisi`;
      same.action = { label: "Buka lamaran", href: `/lamaran?${new URLSearchParams({ view: "list", q: job.company })}` };
    } else {
      groups.set(key, { jobs: [job], title, detail: todo ? `${job.company}, ${job.title}` : base.detail, dueAt, action: todo ? { label: "Buka lamaran", href: `/jobs/${job.id}` } : base.action, ...(stuck ? { stuck: true } : {}), ...(coming ? { interview: true } : {}) });
    }
  }

  const at = (t: TodayTask) => (t.dueAt ? Date.parse(t.dueAt) : Number.MAX_SAFE_INTEGER);
  // An offer or an interview in the next two days comes before old follow-ups: those hid it under "Lihat … lagi".
  const urgent = (t: TodayTask) => t.jobs.some((j) => j.stage === "offer") || (t.interview && at(t) - now.getTime() < 2 * 86_400_000);
  const tasks = [...groups.values()].sort((a, b) => Number(!!urgent(b)) - Number(!!urgent(a)) || at(a) - at(b));
  if (ready.length === 1) {
    const [job] = ready;
    tasks.push({ jobs: ready, title: job.todo ?? `Kirim lamaran ke ${job.company}`, detail: job.title, dueAt: job.next_action_at, action: openRun(job) ? { label: "Cek dan kirim", href: `/lamaran/kirim?job=${job.id}` } : isHttp(job.url) ? { label: "Buka form", href: job.url, external: true } : { label: "Buka lamaran", href: `/jobs/${job.id}` } });
  } else if (ready.length > 1) {
    tasks.push({ jobs: ready, title: `Kirim ${ready.length} lamaran yang siap`, detail: ready.slice(0, 3).map((j) => j.company).join(", "), dueAt: null, action: { label: "Buka antrean", href: "/lamaran/kirim" } });
  }
  return tasks;
}
