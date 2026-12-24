import { Cron } from "croner";
import { readConfig } from "../lib/config";
import { safeJson } from "../lib/settings";

/** The running timers of the automatic search, one per account. */
export function scheduler(run: (ownerId: string) => void, log: (m: string) => void) {
  /** `cron` is null for an expression that cannot run: remembered, so it is reported once and not every 30 seconds. */
  const schedules = new Map<string, { expression: string; cron: Cron | null }>();

  /** Makes the timers match the stored settings. */
  function sync(rows: { owner_id: string; value: string }[]) {
    const wanted = new Map<string, string>();
    for (const row of rows) {
      const { enabled, cron } = readConfig("automation", safeJson(row.value));
      if (enabled) wanted.set(row.owner_id, cron);
    }
    for (const [ownerId, { expression, cron }] of schedules) {
      if (wanted.get(ownerId) === expression) continue;
      cron?.stop();
      schedules.delete(ownerId);
    }
    for (const [ownerId, expression] of wanted) {
      if (schedules.has(ownerId)) continue;
      let cron: Cron | null = null;
      try {
        cron = new Cron(expression, () => run(ownerId));
        log(`Scheduler on for ${ownerId.slice(0, 8)}: "${expression}" — next ${cron.nextRun()?.toLocaleString()}`);
      } catch (error) {
        log(`Invalid cron "${expression}": ${(error as Error).message}`);
      }
      schedules.set(ownerId, { expression, cron });
    }
  }

  return { sync, stop: () => schedules.forEach((s) => s.cron?.stop()), next: (ownerId: string) => schedules.get(ownerId)?.cron?.nextRun() ?? null };
}
