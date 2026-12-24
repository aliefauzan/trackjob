import { isApplyLost, isOpen } from "./apply-rules";
import { INTERVIEW_RUNS_MS, waitingOn } from "./turn";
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
  const ready = mine.filter((j) => {
    const run = openRun(j);
    return j.stage === "ready" && (!run || run.status === "ready" || isApplyLost(run, now));
  });
  const groups = new Map<string, TodayTask>();

  for (const job of mine) {
    const stuck = openRun(job)?.status === "needs_you" ? openRun(job) : undefined;
    if (job.stage === "ready" && !stuck) continue;
    const coming = !!job.interview_at && Date.parse(job.interview_at) + INTERVIEW_RUNS_MS >= now.getTime();
    const base = stuck
      ? { title: stuck.needs ?? "Asisten butuh lo", detail: `Lamaran ${job.company}, ${job.title}`, action: { label: "Lanjutin lamaran", href: `/lamaran/kirim?job=${job.id}` } }
      : coming
      ? { title: `Siapin interview ${job.company}`, detail: job.title, action: { label: "Buka bahan interview", href: `/jobs/${job.id}?tab=prep` } }
      : job.stage === "applied"
        ? { title: `Follow-up ke ${job.company}`, detail: "Belum ada balasan sampai hari ini.", action: { label: "Tulis pesan", href: `/jobs/${job.id}?tab=messages` } }
        : job.interview_at && job.stage.startsWith("interview")
          ? { title: `Tanya hasil interview ke ${job.company}`, detail: job.title, action: { label: "Tulis pesan", href: `/jobs/${job.id}?tab=messages` } }
          : { title: `Cek kabar dari ${job.company}`, detail: job.title, action: { label: "Buka lamaran", href: `/jobs/${job.id}` } };
    const todo = stuck ? null : job.todo;
    const title = todo ?? base.title;
    const dueAt = stuck ? null : coming ? job.interview_at : (job.next_action_at ?? job.interview_at);
    const key = `${job.company.toLowerCase()}|${title.toLowerCase()}`;
    const same = groups.get(key);
    if (same) {
      same.jobs.push(job);
      if (dueAt && (!same.dueAt || dueAt < same.dueAt)) same.dueAt = dueAt;
      same.detail = `${same.jobs.length} posisi`;
      same.action = { label: "Buka lamaran", href: "/lamaran?view=list" };
    } else {
      groups.set(key, { jobs: [job], title, detail: todo ? `${job.company}, ${job.title}` : base.detail, dueAt, action: todo ? { label: "Buka lamaran", href: `/jobs/${job.id}` } : base.action });
    }
  }

  const at = (t: TodayTask) => (t.dueAt ? Date.parse(t.dueAt) : Number.MAX_SAFE_INTEGER);
  const tasks = [...groups.values()].sort((a, b) => at(a) - at(b));
  if (ready.length === 1) {
    const [job] = ready;
    tasks.push({ jobs: ready, title: job.todo ?? `Kirim lamaran ke ${job.company}`, detail: job.title, dueAt: job.next_action_at, action: openRun(job) ? { label: "Cek dan kirim", href: `/lamaran/kirim?job=${job.id}` } : isHttp(job.url) ? { label: "Buka form", href: job.url, external: true } : { label: "Buka lamaran", href: `/jobs/${job.id}` } });
  } else if (ready.length > 1) {
    tasks.push({ jobs: ready, title: `Kirim ${ready.length} lamaran yang siap`, detail: ready.slice(0, 3).map((j) => j.company).join(", "), dueAt: null, action: { label: "Buka antrean", href: "/lamaran/kirim" } });
  }
  return tasks;
}
