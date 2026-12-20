import { describe, expect, it, vi } from "vitest";

interface Row {
  id: number;
  status: string;
  last_event_at: string;
  stop_requested: boolean;
  [k: string]: unknown;
}

interface TaskRow {
  id: number;
  owner_id: string;
  type: string;
  payload: string;
  status: string;
  created_at: string;
}

const { fake, runHunt } = vi.hoisted(() => {
  const fake = {
    rows: [] as Row[],
    tasks: [] as TaskRow[],
    nextId: 1,
    lock: Promise.resolve() as Promise<unknown>,
    now: () => new Date(),
  };
  return { fake, runHunt: vi.fn<(...args: unknown[]) => Promise<object>>(async () => ({ status: "done", perSource: {}, best: [] })) };
});

vi.mock("../auth", () => ({ currentOwnerId: async () => "owner-1" }));

vi.mock("../db", () => {
  // Minimal stand-in for postgres.js: dispatches on the SQL text. `begin` serialises transactions,
  // like the advisory lock does in Postgres.
  const run = async (strings: TemplateStringsArray, values: unknown[]) => {
    const text = strings.join("?").replace(/\s+/g, " ");
    if (text.includes("pg_advisory_xact_lock")) return [];
    if (text.includes("task_id is not null")) {
      const closed = fake.rows.filter((r) => r.status === "running" && r.task_id != null);
      for (const r of closed) {
        r.status = "failed";
        r.totals = { ...(r.totals as object), ...(values[0] as object) };
      }
      return closed.map((r) => ({ id: r.id }));
    }
    if (text.includes("update hunt_runs set last_event_at = now()")) {
      for (const r of fake.rows) if (r.id === values[1] && r.status === "running") r.last_event_at = fake.now().toISOString();
      return [];
    }
    if (text.includes("from tasks")) {
      const types = (values[1] as { list: string[] }).list;
      return fake.tasks
        .filter((t) => t.owner_id === values[0] && ["queued", "running"].includes(t.status) && types.includes(t.type))
        .filter((t) => t.type !== "score" || JSON.parse(t.payload).huntRun === true)
        .sort((a, b) => a.id - b.id)
        .slice(0, 1);
    }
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
  // `sql(array)` (an `in` list) is a plain array, not a template.
  const tx = Object.assign((s: TemplateStringsArray | string[], ...v: unknown[]) => ("raw" in s ? run(s as TemplateStringsArray, v) : { list: s }), {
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

vi.mock("../pipeline", () => ({ scrape: vi.fn(), scoreJobs: vi.fn(), runPipeline: vi.fn() }));
vi.mock("../refilter", () => ({ refilterJobs: vi.fn() }));
vi.mock("../enrich", () => ({ enrichLinkedin: vi.fn(), enrichAds: vi.fn() }));
vi.mock("./run", async (orig) => ({ ...(await orig<typeof import("./run")>()), runHunt }));

import type { Reporter } from "./reporter";
import { acquireRun, closeWorkerRuns, isStopRequested, pendingHuntTask, RunBusyError, stopReason } from "./store";
import { huntTask } from "./tasks";

function reset() {
  fake.rows = [];
  fake.tasks = [];
  runHunt.mockClear();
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

describe("stopReason (mocked db)", () => {
  it("user for a stop request, taken_over for a run closed by another or gone, null while live", async () => {
    reset();
    const run = await acquireRun("hunt", "button");
    expect(await stopReason(run.id)).toBeNull();
    fake.rows[0].stop_requested = true;
    expect(await stopReason(run.id)).toBe("user");
    fake.rows[0].status = "failed";
    expect(await stopReason(run.id)).toBe("taken_over");
    expect(await stopReason(999)).toBe("taken_over");
  });

  it("touch keeps a quiet live run from counting as dead", async () => {
    reset();
    const run = await acquireRun("hunt", "button");
    fake.rows[0].last_event_at = new Date(Date.now() - 9 * 60_000).toISOString();
    expect(await stopReason(run.id)).toBeNull();
    expect(Date.now() - Date.parse(fake.rows[0].last_event_at)).toBeGreaterThan(8 * 60_000);
    expect(await stopReason(run.id, true)).toBeNull();
    expect(Date.now() - Date.parse(fake.rows[0].last_event_at)).toBeLessThan(5_000);
    // A minute later another hunt still finds it alive.
    fake.now = () => new Date(Date.now() + 60_000);
    await expect(acquireRun("hunt", "terminal")).rejects.toBeInstanceOf(RunBusyError);
  });
});

describe("closeWorkerRuns (mocked db)", () => {
  it("closes only runs started by worker tasks, with a note", async () => {
    reset();
    const worker = await acquireRun("hunt", "button", {}, 5);
    fake.rows.push({ ...fake.rows[0], id: 50, task_id: null, origin: "terminal" });
    expect(await closeWorkerRuns()).toBe(1);
    expect(fake.rows.find((r) => r.id === worker.id)).toMatchObject({ status: "failed", totals: { note: "The worker restarted; its task was queued again." } });
    expect(fake.rows.find((r) => r.id === 50)?.status).toBe("running");
  });
});

describe("pendingHuntTask (mocked db)", () => {
  const task = (id: number, type: string, payload = "{}", status = "queued", owner_id = "owner-1"): TaskRow => ({ id, owner_id, type, payload, status, created_at: "2026-12-21T05:00:00Z" });

  it("finds a queued or running hunt-group task of this owner", async () => {
    reset();
    fake.tasks = [task(1, "signin"), task(2, "tailor"), task(3, "score"), task(4, "hunt", "{}", "done"), task(5, "hunt", "{}", "queued", "owner-2")];
    expect(await pendingHuntTask()).toBeNull();
    fake.tasks.push(task(8, "score", JSON.stringify({ huntRun: true })), task(7, "hunt"));
    expect(await pendingHuntTask()).toMatchObject({ id: 7, type: "hunt" });
  });
});

describe("worker restart (mocked db)", () => {
  it("a requeued hunt task is blocked by its own old run until the worker closes it, then starts a new run", async () => {
    reset();
    // First claim: the run starts, then the worker restarts mid-hunt (runHunt never finishes it).
    await huntTask(5, {}, () => {});
    expect(fake.rows).toMatchObject([{ id: 1, task_id: 5, status: "running" }]);
    // Reclaimed without closing: its own run blocks it.
    await expect(huntTask(5, {}, () => {})).rejects.toThrow("Another hunt is running (run #1");

    expect(await closeWorkerRuns()).toBe(1);
    await huntTask(5, {}, () => {});
    expect(fake.rows.map((r) => [r.id, r.status])).toEqual([[1, "failed"], [2, "running"]]);
    expect(fake.rows[1].task_id).toBe(5);
    expect((runHunt.mock.calls.at(-1)![2] as Reporter).runId).toBe(2);
  });
});
