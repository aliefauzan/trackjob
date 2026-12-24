/**
 * Turn a task's progress text ("Scored 12/79") and start time into what the task toast shows:
 * how far along it is, how long it has run, and roughly when it will finish.
 */

export interface TaskProgressView {
  done: number | null;
  total: number | null;
  /** 0–100, or null when the progress text has no "n/m" count. */
  percent: number | null;
  elapsedMs: number;
  /** Estimated time left from the average pace so far; null until at least one item is done. */
  etaMs: number | null;
}

export function taskProgress(progress: string | null, startedAt: string | null, now = Date.now()): TaskProgressView {
  const start = startedAt ? Date.parse(startedAt) : NaN;
  const elapsedMs = Number.isNaN(start) ? 0 : Math.max(0, now - start);
  // The last "n/m" in the text: "page 2/3" style counts earlier in a message are less useful.
  const counts = [...(progress ?? "").matchAll(/(\d+)\s*\/\s*(\d+)/g)].at(-1);
  if (!counts) return { done: null, total: null, percent: null, elapsedMs, etaMs: null };
  const done = Number(counts[1]);
  const total = Number(counts[2]);
  if (!total || done > total) return { done: null, total: null, percent: null, elapsedMs, etaMs: null };
  const percent = Math.round((done / total) * 100);
  const etaMs = done > 0 && elapsedMs > 0 ? Math.round((elapsedMs / done) * (total - done)) : null;
  return { done, total, percent, elapsedMs, etaMs };
}

/**
 * `taskProgress` for the task cards. Only these tasks count all their work. In the others an "n/m" is one step
 * of many ("page 2/3" of one keyword, "Fixing (1/3)" of one CV): a bar and a finish time made from it are wrong.
 */
export const cardProgress = (task: { type: string; progress: string | null; started_at: string | null }, now = Date.now()): TaskProgressView =>
  taskProgress(["score", "enrich"].includes(task.type) ? task.progress : null, task.started_at, now);

/** What a task says while it runs, in the user's words. The first match wins. */
const DOING: [RegExp, string][] = [
  [/^Extracting text from PDF/, "Lagi baca file-nya"],
  [/^Structuring your CV/, "AI lagi nyusun isi CV lo"],
  [/^Scoring first/, "Nilai lokernya dulu"],
  [/^(Tailoring CV|Mapping requirements)/, "AI lagi nulis CV dan surat lamaran, beberapa menit"],
  [/^(Re-)?rendering/i, "Lagi bikin PDF-nya"],
  [/^Coverage/, "Ada syarat yang belum kejawab, AI lagi benerin CV-nya"],
  [/^Researching/, "AI lagi riset perusahaannya, beberapa menit"],
];

/** The line under a running task, or null for text that only means something in the terminal. */
export function progressText(progress: string | null): string | null {
  // The scheduled search puts the company in front of each step: "[Acme] Rendering PDFs…".
  const [, company, text] = /^(?:\[(.*?)\] (?=[A-Z]))?([\s\S]*)$/.exec(progress ?? "") ?? [];
  const rated = /^Scored (\d+)\/(\d+)(?: · (\d+) failed)?/.exec(text ?? "");
  if (rated) return `AI lagi nilai loker, ${rated[1]} dari ${rated[2]}${rated[3] ? `, ${rated[3]} gagal` : ""}`;
  const doing = DOING.find(([re]) => re.test(text ?? ""))?.[1];
  return doing ? `${company ? `${company}: ` : ""}${doing}` : null;
}

/** 75_000 -> "1m 15s"; 3_900_000 -> "1h 5m"; under a minute -> "45s". */
export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/** Clock time the task should finish, e.g. "13:52". */
export function finishClock(etaMs: number, now = Date.now()): string {
  return new Date(now + etaMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/** A queued task that has waited this long with nothing running means the worker is not picking tasks up. */
export const STUCK_QUEUE_MS = 20_000;

/** Cards the task toast shows per kind; more would cover the page, on a phone all of it. */
export const TOAST_MAX = 2;

/** The cards to draw and how many are left out. Running tasks come before waiting ones. */
export function toastCards<T extends { status: string }>(active: T[]): { shown: T[]; more: number } {
  const sorted = [...active.filter((t) => t.status === "running"), ...active.filter((t) => t.status !== "running")];
  return { shown: sorted.slice(0, TOAST_MAX), more: Math.max(0, sorted.length - TOAST_MAX) };
}
