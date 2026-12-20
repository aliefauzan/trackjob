import nextEnv from "@next/env";
import { afterAll, describe, expect, it, vi } from "vitest";

// Real-Postgres checks of the advisory lock. Opt in with TRACKJOB_DB_TESTS=1 (needs the local Supabase stack).
const enabled = process.env.TRACKJOB_DB_TESTS === "1";

describe.skipIf(!enabled)("acquireRun against the local database", () => {
  const created: number[] = [];

  afterAll(async () => {
    if (!enabled) return;
    const { getDb, closeDb } = await import("../db");
    if (created.length) await getDb()`delete from hunt_runs where id in ${getDb()(created)}`;
    await closeDb();
  });

  it("concurrent acquires yield one run; a dead run is released", async () => {
    // Next skips .env.local when NODE_ENV is "test", so load it as a script would.
    const mode = process.env.NODE_ENV;
    vi.stubEnv("NODE_ENV", "development");
    nextEnv.loadEnvConfig(process.cwd(), true);
    vi.stubEnv("NODE_ENV", mode ?? "test");
    const { getDb } = await import("../db");
    const { runAsOwner } = await import("../auth");
    const { acquireRun, RunBusyError, finishRun } = await import("./store");
    const sql = getDb();
    const [owner] = await sql<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
    await runAsOwner(owner.id, async () => {
      const results = await Promise.allSettled([acquireRun("hunt", "button"), acquireRun("hunt", "schedule"), acquireRun("hunt", "terminal")]);
      const won = results.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof acquireRun>>> => r.status === "fulfilled");
      for (const w of won) created.push(w.value.id);
      expect(won).toHaveLength(1);
      expect(results.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason instanceof RunBusyError)).toBe(true);

      await sql`update hunt_runs set last_event_at = now() - interval '11 minutes' where id = ${won[0].value.id}`;
      const next = await acquireRun("hunt", "button");
      created.push(next.id);
      const [old] = await sql<{ status: string }[]>`select status from hunt_runs where id = ${won[0].value.id}`;
      expect(old.status).toBe("failed");
      await finishRun(next.id, "done");
    });
  });
});
