import nextEnv from "@next/env";
import { afterAll, describe, expect, it, vi } from "vitest";

// Real-Postgres check. Opt in with TRACKJOB_DB_TESTS=1 (needs the local Supabase stack), like hunt/store.db.test.ts.
const enabled = process.env.TRACKJOB_DB_TESTS === "1";
const KEY = `Test Role ${Date.now()} @ Indonesia (remote)`;

describe.skipIf(!enabled)("queryStats against the local database", () => {
  afterAll(async () => {
    if (!enabled) return;
    const { getDb, closeDb } = await import("./db");
    await getDb()`delete from jobs where search_query like ${`${KEY}%`}`;
    await closeDb();
  });

  it("counts a keyword once, whatever window or login the run used", async () => {
    // Next skips .env.local when NODE_ENV is "test", so load it as a script would.
    const mode = process.env.NODE_ENV;
    vi.stubEnv("NODE_ENV", "development");
    nextEnv.loadEnvConfig(process.cwd(), true);
    vi.stubEnv("NODE_ENV", mode ?? "test");
    const { getDb } = await import("./db");
    const { runAsOwner } = await import("./auth");
    const { queryStats } = await import("./repo");
    const sql = getDb();
    const [owner] = await sql<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
    for (const [i, suffix] of ["", " · past 24h", " · signed in"].entries()) {
      await sql`insert into jobs (owner_id, source, external_id, url, title, company, search_query) values (${owner.id}, 'linkedin', ${`${KEY}-${i}`}, 'https://example.com', 'Test', 'Acme', ${KEY + suffix})`;
    }
    const stats = await runAsOwner(owner.id, () => queryStats(60));
    expect(stats.filter((s) => s.query.startsWith(KEY))).toMatchObject([{ query: KEY, jobs: 3 }]);
  });

  it("finds the rating of a job, alone or in a batch", async () => {
    const { getDb } = await import("./db");
    const { runAsOwner } = await import("./auth");
    const { activeTasksForJob } = await import("./repo");
    const sql = getDb();
    const [owner] = await sql<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
    // Stays "running" so that no worker picks it up. The ids belong to no job.
    const [task] = await sql<{ id: number }[]>`insert into tasks (owner_id, type, payload, status) values (${owner.id}, 'score', '{"jobIds":[2000000001,2000000002]}', 'running') returning id`;
    try {
      const ids = (job: number) => runAsOwner(owner.id, async () => (await activeTasksForJob(job)).map((t) => t.id));
      expect([await ids(2000000002), await ids(2000000003)]).toEqual([[task.id], []]);
    } finally {
      await sql`delete from tasks where id = ${task.id}`;
    }
  });
});
