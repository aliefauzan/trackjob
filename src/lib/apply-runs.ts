import type { TransactionSql } from "postgres";
import { applyRefusal, isOpen } from "./apply-rules";
import { currentOwnerId } from "./auth";
import { getDb } from "./db";
import type { ApplyRun, ApplyStatus, ApplyStep, JobRow, MailItem } from "./types";

/** Store for the assistant's apply runs and mail news. The rules that need no database: apply-rules.ts. */

export * from "./apply-rules";

const COLS = "id, job_id, assistant, step, status, needs, form_url, answers, blanks, started_at, last_report_at";

/** The newest run per job, open or closed. */
export async function latestApplyRuns(jobIds?: number[]): Promise<Map<number, ApplyRun>> {
  if (jobIds && !jobIds.length) return new Map();
  const ownerId = await currentOwnerId();
  const sql = getDb();
  const rows = await sql<ApplyRun[]>`
    select distinct on (job_id) ${sql.unsafe(COLS)} from apply_runs
    where owner_id = ${ownerId} ${jobIds ? sql`and job_id in ${sql(jobIds)}` : sql``} order by job_id, id desc`;
  return new Map(rows.map((r) => [r.job_id, r]));
}

export interface ApplyReport {
  assistant: ApplyRun["assistant"];
  step?: ApplyStep;
  status?: ApplyStatus;
  needs?: string | null;
  form_url?: string | null;
  answers?: ApplyRun["answers"];
  blanks?: ApplyRun["blanks"];
}

/** The run after a report. Without a step or a status it only adds answers or the form: the run stays where it is. */
export function nextRun(open: ApplyRun | undefined, r: ApplyReport) {
  const extra = !!open && !r.step && !r.status && !!(r.answers || r.blanks || r.form_url);
  return {
    assistant: r.assistant,
    step: r.step ?? open?.step ?? "read",
    status: r.status ?? (extra ? open.status : "working"),
    // A report without "needs" clears the old request: the user has dealt with it.
    needs: r.needs ?? (extra ? open.needs : null),
    form_url: r.form_url === undefined ? (open?.form_url ?? null) : r.form_url,
    answers: r.answers ?? open?.answers ?? [],
    blanks: r.blanks ?? open?.blanks ?? [],
  };
}

/** One report or close at a time per job, so a report cannot reopen a run that the user closes at that moment. */
const lockJob = (tx: TransactionSql, ownerId: string, jobId: number) => tx`select pg_advisory_xact_lock(hashtext(${`apply:${ownerId}:${jobId}`}))`;

/** Save a report: updates the job's open run, or starts one when there is none. */
export async function reportApply(jobId: number, r: ApplyReport): Promise<ApplyRun> {
  const ownerId = await currentOwnerId();
  return getDb().begin(async (tx) => {
    await lockJob(tx, ownerId, jobId);
    const [job] = await tx<Pick<JobRow, "id" | "stage">[]>`select id, stage from jobs where owner_id = ${ownerId} and id = ${jobId}`;
    if (!job) throw new Error(`No job #${jobId}`);
    const [latest] = await tx<ApplyRun[]>`select ${tx.unsafe(COLS)} from apply_runs where owner_id = ${ownerId} and job_id = ${jobId} order by id desc limit 1`;
    const refusal = applyRefusal(job, latest, r);
    if (refusal) throw new Error(refusal);
    const open = latest && isOpen(latest.status) ? latest : undefined;
    const next = nextRun(open, r);
    const [row] = open
      ? await tx<ApplyRun[]>`
          update apply_runs set assistant = ${next.assistant}, step = ${next.step}, status = ${next.status}, needs = ${next.needs}, form_url = ${next.form_url},
            answers = ${tx.json(next.answers)}, blanks = ${tx.json(next.blanks)}, last_report_at = now()
          where id = ${open.id} returning ${tx.unsafe(COLS)}`
      : await tx<ApplyRun[]>`
          insert into apply_runs (owner_id, job_id, assistant, step, status, needs, form_url, answers, blanks)
          values (${ownerId}, ${jobId}, ${next.assistant}, ${next.step}, ${next.status}, ${next.needs}, ${next.form_url}, ${tx.json(next.answers)}, ${tx.json(next.blanks)})
          returning ${tx.unsafe(COLS)}`;
    return row;
  });
}

/** Close the job's open run, if there is one. */
export async function closeApplyRun(jobId: number, status: "sent" | "stopped"): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb().begin(async (tx) => {
    await lockJob(tx, ownerId, jobId);
    await tx`
      update apply_runs set status = ${status}, needs = null, last_report_at = now()
      where owner_id = ${ownerId} and job_id = ${jobId} and status in ('working','needs_you','ready')`;
  });
}

/** It was not sent after all: the filled-in form waits for the user again. */
export async function reopenSentRun(jobId: number): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`
    update apply_runs set status = 'ready'
    where owner_id = ${ownerId} and job_id = ${jobId} and status = 'sent' and step = 'send'
      and id = (select max(id) from apply_runs where owner_id = ${ownerId} and job_id = ${jobId})`;
}

/** The user did what the assistant asked for: the run goes on. */
export async function resumeApplyRun(jobId: number): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`
    update apply_runs set status = 'working', needs = null, last_report_at = now()
    where owner_id = ${ownerId} and job_id = ${jobId} and status = 'needs_you'`;
}

const MAIL_COLS = "id, job_id, kind, company, summary, url, needs_reply, done, mailed_at";

export async function listMail(limit = 50): Promise<MailItem[]> {
  const ownerId = await currentOwnerId();
  const sql = getDb();
  return sql<MailItem[]>`select ${sql.unsafe(MAIL_COLS)} from mail_items where owner_id = ${ownerId} order by done, mailed_at desc limit ${limit}`;
}

/** Same url = same mail: a second report updates the line. */
export async function saveMail(m: Omit<MailItem, "id" | "done">): Promise<MailItem> {
  const ownerId = await currentOwnerId();
  const sql = getDb();
  const [row] = await sql<MailItem[]>`
    insert into mail_items (owner_id, job_id, kind, company, summary, url, needs_reply, mailed_at)
    values (${ownerId}, ${m.job_id}, ${m.kind}, ${m.company}, ${m.summary}, ${m.url}, ${m.needs_reply}, ${m.mailed_at})
    on conflict (owner_id, url) do update set job_id = excluded.job_id, kind = excluded.kind, company = excluded.company, summary = excluded.summary, needs_reply = excluded.needs_reply, mailed_at = excluded.mailed_at
    returning ${sql.unsafe(MAIL_COLS)}`;
  return row;
}

export async function setMailDone(id: number, done: boolean): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`update mail_items set done = ${done} where owner_id = ${ownerId} and id = ${id}`;
}
