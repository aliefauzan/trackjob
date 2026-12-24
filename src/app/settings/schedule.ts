/**
 * The automatic search is stored as a cron string; people pick times of day.
 * Both directions live here. A cron that is more than "these hours, every day"
 * gives null: the page then shows it as text and leaves it alone.
 */

/** "08.00". One cron string can only hold times that share the same minute. */
export type DayTime = `${string}.${string}`;

const pad = (n: number) => String(n).padStart(2, "0");
const toTime = (hour: number, minute: number): DayTime => `${pad(hour)}.${pad(minute)}`;

/** One comma part of the hour field: "8", "8-12", "*", "*\/4", "8-20/3". Null when it is anything else. */
function hoursOf(part: string): number[] | null {
  const m = /^(?:(\*)|(\d{1,2})(?:-(\d{1,2}))?)(?:\/(\d{1,2}))?$/.exec(part);
  if (!m) return null;
  const [, any, from, to, step] = m;
  // "8/4" means different things to different cron readers.
  if (!any && to == null && step != null) return null;
  const start = any ? 0 : Number(from);
  const end = any ? 23 : to == null ? start : Number(to);
  const by = step == null ? 1 : Number(step);
  if (start > 23 || end > 23 || start > end || by < 1) return null;
  const out: number[] = [];
  for (let h = start; h <= end; h += by) out.push(h);
  return out;
}

/** "0 8,13,19 * * *" → ["08.00", "13.00", "19.00"], or null when times of day cannot say the same thing. */
export function cronToTimes(cron: string): DayTime[] | null {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return null;
  const [minute, hour, ...rest] = fields;
  if (rest.some((f) => f !== "*") || !/^\d{1,2}$/.test(minute) || Number(minute) > 59) return null;
  const hours = new Set<number>();
  for (const part of hour.split(",")) {
    const list = hoursOf(part);
    if (!list) return null;
    list.forEach((h) => hours.add(h));
  }
  return [...hours].sort((a, b) => a - b).map((h) => toTime(h, Number(minute)));
}

/** ["19.00", "08.00"] → "0 8,19 * * *". Null for no times, a bad time, or times with different minutes. */
export function timesToCron(times: string[]): string | null {
  const parsed = times.map((t) => /^(\d{2})\.(\d{2})$/.exec(t)).map((m) => (m ? { h: Number(m[1]), m: Number(m[2]) } : null));
  if (!parsed.length || parsed.some((t) => !t || t.h > 23 || t.m > 59)) return null;
  const list = parsed as { h: number; m: number }[];
  if (list.some((t) => t.m !== list[0].m)) return null;
  const hours = [...new Set(list.map((t) => t.h))].sort((a, b) => a - b);
  return `${list[0].m} ${hours.join(",")} * * *`;
}

/** Times that can still be added next to `times`: every hour, at the minute already in use. */
export function freeTimes(times: DayTime[]): DayTime[] {
  const minute = Number(times[0]?.slice(3) ?? 0);
  return Array.from({ length: 24 }, (_, h) => toTime(h, minute)).filter((t) => !times.includes(t));
}

/** "08.00, 13.00, dan 19.00" */
export function listTimes(times: string[]): string {
  if (times.length < 2) return times.join("");
  if (times.length === 2) return times.join(" dan ");
  return `${times.slice(0, -1).join(", ")}, dan ${times.at(-1)}`;
}
