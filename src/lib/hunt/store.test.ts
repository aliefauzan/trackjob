import { describe, expect, it, vi } from "vitest";

interface Row {
  id: number;
  status: string;
  last_event_at: string;
  stop_requested: boolean;
  [k: string]: unknown;
}

const { fake } = vi.hoisted(() => {
  const fake = {
    rows: [] as Row[],
    nextId: 1,
    lock: Promise.resolve() as Promise<unknown>,
    now: () => new Date(),
  };
  return { fake };
});

vi.mock("../auth", () => ({ currentOwnerId: async () => "owner-1" }));

vi.mock("../db", () => {
  // Minimal stand-in for postgres.js: dispatches on the SQL text. `begin` serialises transactions,
  // like the advisory lock does in Postgres.
  const run = async (strings: TemplateStringsArray, values: unknown[]) => {
    const text = strings.join("?").replace(/\s+/g, " ");
    if (text.includes("pg_advisory_xact_lock")) return [];
    if (text.includes("update hunt_runs set status = 'failed'")) {
      for (const r of fake.rows) {
        if (r.status === "running" && new Date(r.last_event_at).getTime() < fake.now().getTime() - 10 * 60_000) r.status = "failed";
      }
      return [];
    }
    if (text.includes("insert into hunt_runs")) {
      const row: Row = {
        id: fake.nextId++, kind: values[1], origin: values[2], task_id: values[3] ?? null, params: values[4],
        status: "running", started_at: fake.now().toISOString(), finished_at: null,
        last_event_at: fake.now().toISOString(), stop_requested: false, totals: {},
      };
      fake.rows.push(row);
      return [row];
    }
    if (text.includes("select stop_requested, status from hunt_runs")) return fake.rows.filter((r) => r.id === values[1]);
    if (text.includes("from hunt_runs") && text.includes("status = 'running'")) return fake.rows.filter((r) => r.status === "running");
    throw new Error(`unexpected sql: ${text}`);
  };
  const tx = Object.assign((s: TemplateStringsArray, ...v: unknown[]) => run(s, v), {
    unsafe: (x: string) => x,
    json: (x: unknown) => x,
  });
  const sql = Object.assign(tx, {
    begin: async <T>(fn: (t: typeof tx) => Promise<T>) => {
      const prev = fake.lock;
      let release!: () => void;
      fake.lock = new Promise<void>((r) => (release = r));
      await prev;
      try {
        return await fn(tx);
      } finally {
        release();
      }
    },
  });
  return { getDb: () => sql };
});

import { acquireRun, isStopRequested, RunBusyError } from "./store";

function reset() {
  fake.rows = [];
  fake.nextId = 1;
  fake.lock = Promise.resolve();
  fake.now = () => new Date();
}

describe("acquireRun (mocked db)", () => {
  it("throws RunBusyError with the live run on a second acquire", async () => {
    reset();
    const first = await acquireRun("hunt", "button");
    const err = await acquireRun("hunt", "terminal").catch((e) => e);
    expect(err).toBeInstanceOf(RunBusyError);
    expect(err.run.id).toBe(first.id);
    expect(fake.rows).toHaveLength(1);
  });

  it("closes a run dead for over 10 minutes and starts a new one", async () => {
    reset();
    const old = await acquireRun("hunt", "button");
    fake.rows[0].last_event_at = new Date(Date.now() - 11 * 60_000).toISOString();
    const next = await acquireRun("hunt", "button");
    expect(next.id).not.toBe(old.id);
    expect(fake.rows.find((r) => r.id === old.id)?.status).toBe("failed");
    expect(fake.rows.filter((r) => r.status === "running")).toHaveLength(1);
  });

  it("lets exactly one of two concurrent acquires win", async () => {
    reset();
    const results = await Promise.allSettled([acquireRun("hunt", "button"), acquireRun("hunt", "schedule")]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(RunBusyError);
    expect(fake.rows).toHaveLength(1);
  });
});

describe("isStopRequested (mocked db)", () => {
  it("is false for a live run, true once stop is requested", async () => {
    reset();
    const run = await acquireRun("hunt", "button");
    expect(await isStopRequested(run.id)).toBe(false);
    fake.rows[0].stop_requested = true;
    expect(await isStopRequested(run.id)).toBe(true);
  });

  it("is true for a run closed as dead, so the zombie process stops", async () => {
    reset();
    const old = await acquireRun("hunt", "button");
    fake.rows[0].last_event_at = new Date(Date.now() - 11 * 60_000).toISOString();
    await acquireRun("hunt", "button");
    expect(await isStopRequested(old.id)).toBe(true);
  });

  it("is true for a finished or missing run", async () => {
    reset();
    const run = await acquireRun("hunt", "button");
    fake.rows[0].status = "done";
    expect(await isStopRequested(run.id)).toBe(true);
    expect(await isStopRequested(999)).toBe(true);
  });
});
