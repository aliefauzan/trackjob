import { currentOwnerId } from "../auth";
import { getDb } from "../db";
import { isDbId } from "../db-id";
import { isRunDead } from "./state";
import type { HuntEvent, HuntRun, RunKind, RunOrigin, RunStatus, StopReason } from "./types";

export class RunBusyError extends Error {
  constructor(public run: HuntRun) {
    super(`A hunt run is already active (#${run.id}, ${run.kind})`);
    this.name = "RunBusyError";
  }
}

const RUN_COLUMNS = "id, kind, origin, task_id, params, status, started_at, finished_at, last_event_at, stop_requested, totals";

export async function activeRun(): Promise<HuntRun | null> {
  const ownerId = await currentOwnerId();
  const rows = await getDb()<HuntRun[]>`
    select ${getDb().unsafe(RUN_COLUMNS)} from hunt_runs where owner_id = ${ownerId} and status = 'running' order by id desc
  `;
  return rows.find((run) => !isRunDead(run.last_event_at, new Date())) ?? null;
}

/** Starts a run, or throws RunBusyError when one is already alive for this owner. */
export async function acquireRun(
  kind: RunKind,
  origin: RunOrigin,
  params: Record<string, unknown> = {},
  taskId?: number,
): Promise<HuntRun> {
  const ownerId = await currentOwnerId();
  return getDb().begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtext('hunt:' || ${ownerId}::text))`;
    const running = await tx<HuntRun[]>`
      select ${tx.unsafe(RUN_COLUMNS)} from hunt_runs where owner_id = ${ownerId} and status = 'running' order by id desc
    `;
    const now = new Date();
    const alive = running.find((run) => !isRunDead(run.last_event_at, now));
    if (alive) throw new RunBusyError(alive);
    // Crashed runs never finish themselves; close them so they stop showing as running.
    await tx`
      update hunt_runs set status = 'failed', finished_at = now()
      where owner_id = ${ownerId} and status = 'running' and last_event_at < now() - interval '10 minutes'
    `;
    const [run] = await tx<HuntRun[]>`
      insert into hunt_runs (owner_id, kind, origin, task_id, params)
      values (${ownerId}, ${kind}, ${origin}, ${taskId ?? null}, ${tx.json(params as never)})
      returning ${tx.unsafe(RUN_COLUMNS)}
    `;
    return run;
  });
}

export async function appendEvents(runId: number, events: Omit<HuntEvent, "id" | "run_id" | "at">[]): Promise<void> {
  if (!events.length) return;
  const ownerId = await currentOwnerId();
  const sql = getDb();
  await sql.begin(async (tx) => {
    const rows = events.map((e) => [ownerId, runId, e.node, e.kind, tx.json(e.data as never)]);
    await tx`insert into hunt_events (owner_id, run_id, node, kind, data) values ${tx(rows as never)}`;
    await tx`update hunt_runs set last_event_at = now() where owner_id = ${ownerId} and id = ${runId}`;
  });
}

export async function listEvents(runId: number, afterId: number, limit = 1000): Promise<HuntEvent[]> {
  const ownerId = await currentOwnerId();
  return getDb()<HuntEvent[]>`
    select id, run_id, node, kind, data, at from hunt_events
    where owner_id = ${ownerId} and run_id = ${runId} and id > ${afterId} order by id limit ${limit}
  `;
}

export async function getRun(id: number): Promise<HuntRun | null> {
  if (!isDbId(id)) return null;
  const ownerId = await currentOwnerId();
  const [run] = await getDb()<HuntRun[]>`
    select ${getDb().unsafe(RUN_COLUMNS)} from hunt_runs where owner_id = ${ownerId} and id = ${id}
  `;
  return run ?? null;
}

export async function listRuns(limit = 20): Promise<HuntRun[]> {
  const ownerId = await currentOwnerId();
  return getDb()<HuntRun[]>`
    select ${getDb().unsafe(RUN_COLUMNS)} from hunt_runs where owner_id = ${ownerId} order by id desc limit ${limit}
  `;
}

export async function requestStop(runId: number): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`update hunt_runs set stop_requested = true where owner_id = ${ownerId} and id = ${runId} and status = 'running'`;
}

/**
 * Why the run should stop at its next checkpoint, or null to go on: `user` when Stop was requested,
 * `taken_over` when the run is no longer `running` or gone (closed as dead by a newer run while this
 * process was asleep). `touch` also bumps `last_event_at` of a live run, so a long quiet step is not
 * taken for dead.
 */
export async function stopReason(runId: number, touch = false): Promise<StopReason | null> {
  const ownerId = await currentOwnerId();
  const sql = getDb();
  const [row] = await sql<{ stop_requested: boolean; status: string }[]>`
    select stop_requested, status from hunt_runs where owner_id = ${ownerId} and id = ${runId}
  `;
  if (!row || row.status !== "running") return "taken_over";
  if (row.stop_requested) return "user";
  if (touch) await sql`update hunt_runs set last_event_at = now() where owner_id = ${ownerId} and id = ${runId} and status = 'running'`;
  return null;
}

/**
 * True when the run should stop at its next checkpoint: stop was requested, or the run is no longer
 * `running` (finished, or closed as dead by a newer run while this process was asleep).
 */
export async function isStopRequested(runId: number): Promise<boolean> {
  return (await stopReason(runId)) !== null;
}

/** The database did not answer, so the same query can work a moment later. */
const isAway = (e: unknown) => /^(ECONN|EPIPE|ETIMEDOUT|CONNECT|57P0)/.test(String((e as { code?: unknown } | null)?.code ?? ""));

/**
 * Closes a run. Waits for a database that is away for a moment (about a minute): often that is what ended the run, and
 * a run that stays open refuses every new hunt for 10 minutes.
 */
export async function finishRun(runId: number, status: Exclude<RunStatus, "running">, totals: Record<string, unknown> = {}): Promise<void> {
  const ownerId = await currentOwnerId();
  for (let attempt = 0; ; attempt++) {
    try {
      await getDb()`
        update hunt_runs set status = ${status}, finished_at = now(), totals = ${getDb().json(totals as never)}
        where owner_id = ${ownerId} and id = ${runId}
      `;
      return;
    } catch (e) {
      if (attempt >= 6 || !isAway(e)) throw e;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** Math.min(attempt, 4)));
    }
  }
}

/**
 * Worker start: closes the runs an earlier worker process left `running` (only the worker starts
 * runs with a task id). Their tasks were requeued and start a new run. Every owner. Returns how many.
 */
export async function closeWorkerRuns(): Promise<number> {
  const sql = getDb();
  const rows = await sql<{ id: number }[]>`
    update hunt_runs set status = 'failed', finished_at = now(),
      totals = coalesce(totals, '{}'::jsonb) || ${sql.json({ note: "The worker restarted; its task was queued again." } as never)}
    where status = 'running' and task_id is not null
    returning id
  `;
  return rows.length;
}

/** Task types that take the hunt-run lock (`score` only with `huntRun`). Signing in is not one. */
const HUNT_TASK_TYPES = ["pipeline", "scrape", "score", "hunt", "hunt_source", "refilter", "enrich"];

/** The oldest queued or running hunt task of this owner, if any: a second Run must wait for it. */
export async function pendingHuntTask(): Promise<{ id: number; type: string; created_at: string } | null> {
  const ownerId = await currentOwnerId();
  const sql = getDb();
  const [row] = await sql<{ id: number; type: string; created_at: string }[]>`
    select id, type, created_at from tasks
    where owner_id = ${ownerId} and status in ('queued', 'running') and type in ${sql(HUNT_TASK_TYPES)}
      and (type <> 'score' or payload::jsonb @> '{"huntRun": true}'::jsonb)
    order by id limit 1
  `;
  return row ?? null;
}

export interface RunJobRow {
  id: number;
  title: string;
  company: string;
  location: string;
  score: number | null;
  stage: string;
  source_node: string | null;
}

/**
 * Jobs the hunt graph lists for a run, read live: the jobs the run found (`hunt_run_id`) and any job
 * a node of the run reported (`job` events: rated, shortlisted, tailored, filled).
 */
export async function listRunJobs(runId: number, limit = 2000): Promise<RunJobRow[]> {
  const ownerId = await currentOwnerId();
  return getDb()<RunJobRow[]>`
    select id, title, company, location, score, stage, source_node from jobs
    where owner_id = ${ownerId} and (
      hunt_run_id = ${runId}
      or id in (
        select (data->>'jobId')::int from hunt_events
        where owner_id = ${ownerId} and run_id = ${runId} and kind = 'job' and data ? 'jobId'
      )
    )
    order by id limit ${limit}
  `;
}
