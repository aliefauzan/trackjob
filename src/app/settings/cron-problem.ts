import { Cron } from "croner";

const MIN_GAP_MIN = 15;

/** Why this schedule cannot be used, or null. "* 8 * * *" looks like "at 8", but it searches 60 times. */
export function cronProblem(expression: string): string | null {
  let runs: Date[];
  try {
    const cron = new Cron(expression.trim(), { paused: true });
    runs = cron.nextRuns(30);
    cron.stop();
  } catch {
    return `Jadwal cron "${expression}" nggak bisa dibaca. Contoh yang bener: 0 8 * * *`;
  }
  if (!runs.length) return `Jadwal cron "${expression}" nggak pernah jalan.`;
  if (runs.some((r, i) => i > 0 && r.getTime() - runs[i - 1].getTime() < MIN_GAP_MIN * 60_000)) {
    return `Jadwal cron "${expression}" terlalu rapat. Kasih jarak minimal ${MIN_GAP_MIN} menit, biar akun dan jatah asisten lo aman.`;
  }
  return null;
}
