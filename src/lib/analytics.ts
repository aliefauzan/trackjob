import { sourceLabel } from "./config";

/** Pure numbers and sentences for /analitik. The queries are in repo.ts. */

/** The finding of the page: how often applications get an answer. Small numbers are said exactly. */
export function replyTitle(sent: number, replied: number): string {
  const n = (x: number) => x.toLocaleString("id-ID");
  if (!sent) return "Belum ada lamaran terkirim";
  if (!replied) return sent === 1 ? "Lamaran pertama lo belum dibalas" : `Belum ada balasan dari ${n(sent)} lamaran`;
  if (replied >= sent) return sent === 1 ? "Lamaran pertama lo dibalas" : `Semua ${n(sent)} lamaran lo dibalas`;
  // "1 dari 4" only when it is close to the truth; otherwise the exact count reads better.
  const every = Math.round(sent / replied);
  if (sent < 10 || every < 2) return `${n(replied)} dari ${n(sent)} lamaran lo dibalas`;
  return `1 dari ${n(every)} lamaran lo dibalas`;
}

export interface Week {
  /** Monday, local time, YYYY-MM-DD. */
  start: string;
  count: number;
}

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function monday(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
}

/**
 * Applications per week (Monday to Sunday), oldest first, ending with this week. Weeks without any
 * are in the list too. Starts at the first application, but never shows more than `max` weeks.
 */
export function weeklySent(appliedAt: string[], now: Date, max = 6): Week[] {
  const counts = new Map<string, number>();
  let first = monday(now);
  for (const iso of appliedAt) {
    const start = monday(new Date(iso));
    counts.set(day(start), (counts.get(day(start)) ?? 0) + 1);
    if (start < first) first = start;
  }
  const weeks: Week[] = [];
  for (let d = monday(now); weeks.length < max && d >= first; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7)) {
    weeks.unshift({ start: day(d), count: counts.get(day(d)) ?? 0 });
  }
  return weeks;
}

export interface SourceOutcome {
  source: string;
  sent: number;
  rejected: number;
  advanced: number;
}

/** A job source by the name the user knows. */
export function siteName(source: string): string {
  if (source === "manual") return "Tambah sendiri";
  if (source === "web" || source === "agentreach") return "Pencarian web";
  if (source === "linkedinpost") return "Postingan LinkedIn";
  return sourceLabel(source);
}

/** Sources with the same name as one row, only those with enough applications to say something, most sent first. */
export function siteOutcomes(rows: SourceOutcome[], minSent = 5): (Omit<SourceOutcome, "source"> & { name: string; chance: number })[] {
  const by = new Map<string, { sent: number; rejected: number; advanced: number }>();
  for (const r of rows) {
    const name = siteName(r.source);
    const sum = by.get(name) ?? { sent: 0, rejected: 0, advanced: 0 };
    by.set(name, { sent: sum.sent + r.sent, rejected: sum.rejected + r.rejected, advanced: sum.advanced + r.advanced });
  }
  return [...by]
    .filter(([, r]) => r.sent >= minSent)
    .map(([name, r]) => ({ name, ...r, chance: r.advanced / r.sent }))
    .sort((a, b) => b.sent - a.sent || a.name.localeCompare(b.name));
}
