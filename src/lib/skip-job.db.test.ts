import nextEnv from "@next/env";
import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Real-Postgres check. Opt in with TRACKJOB_DB_TESTS=1 (needs the local Supabase stack), like hunt/store.db.test.ts.
const enabled = process.env.TRACKJOB_DB_TESTS === "1";
const A = crypto.randomUUID();
const B = crypto.randomUUID();
const old = "2020-01-01T00:00:00Z";

describe.skipIf(!enabled)("taking jobs off the to-review list", () => {
  let sql: ReturnType<(typeof import("./db"))["getDb"]>;
  const add = async (owner: string, more: Record<string, unknown> = {}) => {
    const row = { owner_id: owner, source: "kalibrr", external_id: crypto.randomUUID(), url: "https://example.com", title: "Engineer", company: "Acme", stage: "new", posted_at: old, ...more };
    return (await sql<{ id: number }[]>`insert into jobs ${sql(row)} returning id`)[0].id;
  };
  const stage = async (id: number) => (await sql<{ stage: string }[]>`select stage from jobs where id = ${id}`)[0].stage;

  beforeAll(async () => {
    const mode = process.env.NODE_ENV;
    vi.stubEnv("NODE_ENV", "development");
    nextEnv.loadEnvConfig(process.cwd(), true);
    vi.stubEnv("NODE_ENV", mode ?? "test");
    sql = (await import("./db")).getDb();
    await sql`insert into auth.users (id, email) values (${A}, ${`${A}@example.com`}), (${B}, ${`${B}@example.com`})`;
  });
  afterAll(async () => {
    if (!enabled) return;
    await sql`delete from auth.users where id in (${A}, ${B})`;
    await (await import("./db")).closeDb();
  });

  it("re-checks only your own jobs, and keeps a starred one and one you added yourself", async () => {
    const { runAsOwner } = await import("./auth");
    const { refilterJobs } = await import("./refilter");
    const [mine, theirs, starred, byHand] = [await add(A), await add(B), await add(A, { starred: 1 }), await add(A, { source: "manual" })];
    await runAsOwner(A, () => refilterJobs({ days: 30, sinceHours: 0, dry: false, open: false, checkLinkedin: false }, () => {}));
    expect([await stage(mine), await stage(theirs), await stage(starred), await stage(byHand)]).toEqual(["skipped", "new", "new", "new"]);
    expect(await sql`select from_stage, to_stage, message from events where job_id = ${mine}`).toMatchObject([{ from_stage: "new", to_stage: "skipped", message: "Re-filter: posted over 30 days ago" }]);
  });

  it("leaves a job that the user took back from Dilewati, on every way out", async () => {
    const { runAsOwner } = await import("./auth");
    const [{ refilterJobs }, { expireStaleJobs }, { skipStaleJobs }, { setStage }] = [await import("./refilter"), await import("./filters"), await import("./stale-jobs"), await import("./repo")];
    const id = await add(A);
    await runAsOwner(A, async () => {
      await expireStaleJobs();
      expect(await stage(id)).toBe("skipped");
      await setStage(id, "new", "Restored");
      await expireStaleJobs();
      await skipStaleJobs();
      await refilterJobs({ days: 30, sinceHours: 0, dry: false, open: false, checkLinkedin: false }, () => {});
    });
    expect(await stage(id)).toBe("new");
  });

  it("an application without a sent date does not get today's date when it comes back to Nunggu balasan", async () => {
    const { runAsOwner } = await import("./auth");
    const { setStage } = await import("./repo");
    const [undated, unsent] = [await add(A, { stage: "applied" }), await add(A, { stage: "ready" })];
    await runAsOwner(A, async () => {
      await setStage(undated, "assessment");
      expect((await setStage(undated, "applied"))?.applied_at).toBeNull();
      expect((await setStage(unsent, "applied"))?.applied_at).not.toBeNull();
    });
  });

  it("lists every row when asked to", async () => {
    const { runAsOwner } = await import("./auth");
    const { listJobs } = await import("./repo");
    await sql`insert into jobs (owner_id, source, external_id, url, title, company, stage) select ${B}, 'x', g::text, '', 't', 'c', 'skipped' from generate_series(1, 301) g`;
    const n = async (limit?: null) => (await runAsOwner(B, () => listJobs({ stages: ["skipped"], limit }))).length;
    expect([await n(), await n(null)]).toEqual([300, 301]);
  });

  it("leaves a job that was sent while the check ran", async () => {
    const { runAsOwner } = await import("./auth");
    const { skipJob } = await import("./repo");
    const id = await add(A);
    let moving: Promise<boolean>;
    await sql.begin(async (tx) => {
      await tx`update jobs set stage = 'applied' where id = ${id}`;
      moving = runAsOwner(A, () => skipJob(id, "posting removed", "Re-filter: posting removed"));
      await new Promise((r) => setTimeout(r, 200));
    });
    expect(await moving!).toBe(false);
    expect(await stage(id)).toBe("applied");
    expect(await sql`select 1 from events where job_id = ${id}`).toHaveLength(0);
  });
});
