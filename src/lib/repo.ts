import { currentOwnerId } from "./auth";
import { extractSalary } from "./salary";
import { getDb } from "./db";
import { isDbId } from "./db-id";
import { roleKey } from "./role-key";
import type { VacancyRow } from "./same-vacancy";
import { sanitizeJobHtml } from "./sanitize-html";
import { readMatch } from "./stored-json";
import {
  ACTIVE_STAGES,
  STAGES,
  type AnswerRow,
  type ContactRow,
  type DocumentRow,
  type EventRow,
  type JobRow,
  type Match,
  type PrepRow,
  type Stage,
  type TaskRow,
  type TaskType,
} from "./types";

export interface NewJob {
  source: string;
  external_id: string;
  url: string;
  apply_type?: string;
  title: string;
  company: string;
  company_url?: string | null;
  company_logo?: string | null;
  location?: string | null;
  employment_type?: string | null;
  seniority?: string | null;
  industries?: string | null;
  job_function?: string | null;
  description_html?: string | null;
  description_text?: string | null;
  posted_at?: string | null;
  applicants?: string | null;
  salary?: string | null;
  search_query?: string | null;
  filter_reason?: string | null;
  stage?: Stage;
  hunt_run_id?: number | null;
  source_node?: string | null;
}

const ONE_LINE = new Set(["title", "company", "location", "salary"]);

/**
 * Text from a job site without control characters: printed in a terminal by `pnpm hunt` and `pnpm tj`, an escape code in a
 * job title could rewrite the screen or the clipboard. Tabs and line ends stay, except in fields of one line.
 */
export function withoutControls<T extends object>(row: T): T {
  const clean = (key: string, v: unknown) => {
    if (typeof v !== "string") return v;
    const text = v.replace(/\r\n/g, "\n");
    return (ONE_LINE.has(key) ? text.replace(/[\n\t]+/g, " ") : text).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
  };
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, clean(k, v)])) as T;
}

export async function insertJob(input: NewJob): Promise<number | null> {
  const job = withoutControls(input);
  // The link becomes a button, and the worker opens it: a web address or nothing.
  if (!/^https?:\/\//i.test(job.url)) job.url = "";
  const owner_id = await currentOwnerId();
  const sql = getDb();
  const [inserted] = await sql<Pick<JobRow, "id">[]>`
    insert into jobs (
      owner_id, source, external_id, url, apply_type, title, company, company_url, company_logo, location,
      employment_type, seniority, industries, job_function, description_html, description_text, posted_at,
      applicants, salary, search_query, filter_reason, stage, hunt_run_id, source_node
    ) values (
      ${owner_id}, ${job.source}, ${job.external_id}, ${job.url}, ${job.apply_type ?? "unknown"}, ${job.title},
      ${job.company}, ${job.company_url ?? null}, ${job.company_logo ?? null}, ${job.location ?? null},
      ${job.employment_type ?? null}, ${job.seniority ?? null}, ${job.industries ?? null}, ${job.job_function ?? null},
      ${job.description_html ? sanitizeJobHtml(job.description_html) : null}, ${job.description_text ?? null}, ${job.posted_at ?? null}, ${job.applicants ?? null},
      ${job.salary || extractSalary(job.description_text)}, ${job.search_query ?? null}, ${job.filter_reason ?? null},
      ${job.stage ?? (job.filter_reason ? "skipped" : "new")}, ${job.hunt_run_id ?? null}, ${job.source_node ?? null}
    )
    on conflict (owner_id, source, external_id) do nothing
    returning id
  `;
  if (!inserted) return null;
  await addEvent(inserted.id, "system", job.filter_reason ? `Auto-skipped: ${job.filter_reason}` : `Found via ${job.source}`);
  return inserted.id;
}

export async function jobExists(source: string, externalId: string): Promise<boolean> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()`select 1 from jobs where owner_id = ${ownerId} and source = ${source} and external_id = ${externalId}`;
  return !!row;
}

/** The old ad closed or got too old by itself, and this one was posted after that one was found: the role is open again. */
export function openedAgain(old: Pick<JobRow, "stage" | "filter_reason" | "scraped_at">, postedAt?: string | null): boolean {
  if (!postedAt || old.stage !== "skipped" || !/^(posted (more than|over) |(LinkedIn: )?no longer accepting|posting removed)/.test(old.filter_reason ?? "")) return false;
  return new Date(postedAt).getTime() > new Date(old.scraped_at).getTime();
}

/** The same role at the same company from any source: boards write "PT Acme", "PT. Acme Tbk" and "Acme". */
export async function findDuplicate(company: string, title: string, postedAt?: string | null): Promise<JobRow | undefined> {
  const ownerId = await currentOwnerId();
  const rows = await getDb()<Pick<JobRow, "id" | "company" | "title" | "stage" | "filter_reason" | "scraped_at">[]>`
    select id, company, title, stage, filter_reason, scraped_at from jobs where owner_id = ${ownerId} and lower(title) = lower(${title}) order by id
  `;
  const key = roleKey({ company, title });
  const same = rows.find((r) => roleKey(r) === key && !openedAgain(r, postedAt));
  return same && getJob(same.id);
}

export async function getJob(id: number): Promise<JobRow | undefined> {
  if (!isDbId(id)) return undefined;
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<JobRow[]>`select * from jobs where owner_id = ${ownerId} and id = ${id}`;
  return row;
}

export interface JobFilter {
  stages?: Stage[];
  minScore?: number;
  q?: string;
  unscoredOnly?: boolean;
  /** Rated at least this high, or not rated yet. */
  scoreFrom?: number;
  /** Only jobs that were actually sent (have an applied date). */
  appliedOnly?: boolean;
  starredOnly?: boolean;
  sort?: "score" | "recent" | "posted";
  /** Not the ones the user took back from Dilewati: that was a decision, so a filter or their age must not undo it. */
  notTakenBack?: boolean;
  /** 300 when left out, null for every row. */
  limit?: number | null;
}

const LIST_COLUMNS = [
  "id", "owner_id", "source", "external_id", "url", "apply_type", "title", "company", "company_url", "company_logo", "location",
  "employment_type", "seniority", "industries", "job_function", "null::text as description_html", "case when stage = 'skipped' then null else description_text end as description_text", "posted_at",
  "applicants", "salary", "search_query", "scraped_at", "score", "match_json", "scored_at", "filter_reason", "stage", "stage_updated_at",
  "applied_at", "interview_at", "next_action_at", "next_action_note", "notes", "contact_name", "contact_email", "salary_offer", "starred",
  "cv_doc_url", "cv_doc_label", "waiting_on", "todo",
].join(", ");

/** Only the user takes a job out of Dilewati, so a move from there says "I want to see this one". */
export const notTakenBack = () => getDb()`not exists (select 1 from events e where e.job_id = jobs.id and e.from_stage = 'skipped')`;

export async function listJobs(f: JobFilter = {}): Promise<JobRow[]> {
  const ownerId = await currentOwnerId();
  const sql = getDb();
  const conditions = [sql`owner_id = ${ownerId}`];
  if (f.stages?.length) conditions.push(sql`stage in ${sql(f.stages)}`);
  if (f.minScore != null) conditions.push(sql`score >= ${f.minScore}`);
  if (f.scoreFrom != null) conditions.push(sql`(score is null or score >= ${f.scoreFrom})`);
  if (f.unscoredOnly) conditions.push(sql`score is null`);
  if (f.appliedOnly) conditions.push(sql`applied_at is not null`);
  if (f.starredOnly) conditions.push(sql`starred = 1`);
  if (f.notTakenBack) conditions.push(notTakenBack());
  if (f.q) {
    // Literal text: "%" and "_" in the search box must not act as wildcards.
    const q = `%${f.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conditions.push(sql`(title ilike ${q} or company ilike ${q} or location ilike ${q})`);
  }
  const where = conditions.reduce((all, condition) => sql`${all} and ${condition}`);
  const order = f.sort === "recent"
    ? sql`scraped_at desc`
    : f.sort === "posted"
      ? sql`posted_at desc nulls last`
      : sql`score desc nulls last, scraped_at desc`;
  // Lists never render the HTML description (a third of the table's size), nor any text of a skipped job; getJob loads it.
  return sql<JobRow[]>`select ${sql.unsafe(LIST_COLUMNS)} from jobs where ${where} order by starred desc, ${order} limit ${f.limit === undefined ? 300 : f.limit}`;
}

/** Every job that waits for a decision, without its ad: enough to see that two of them are one vacancy (lib/same-vacancy.ts). */
export async function waitingVacancies(): Promise<VacancyRow[]> {
  const ownerId = await currentOwnerId();
  return getDb()<VacancyRow[]>`
    select id, source, title, company, location, score, starred, coalesce(length(description_text), 0) as text_length
    from jobs where owner_id = ${ownerId} and stage in ('new', 'shortlisted')`;
}

export async function updateJob(id: number, patch: Partial<Omit<JobRow, "id">>): Promise<void> {
  patch = withoutControls(patch);
  if (patch.description_html) patch = { ...patch, description_html: sanitizeJobHtml(patch.description_html) };
  const ownerId = await currentOwnerId();
  const keys = Object.keys(patch).filter((key) => key !== "owner_id") as (keyof typeof patch)[];
  if (!keys.length) return;
  const sql = getDb();
  await sql`update jobs set ${sql(patch, ...keys)} where owner_id = ${ownerId} and id = ${id}`;
}

/** Every job with what is needed to find its company's logo, newest first. */
export async function logoRows(): Promise<{ id: number; source: string; external_id: string; url: string; company: string; company_logo: string | null; stage: Stage }[]> {
  const ownerId = await currentOwnerId();
  return getDb()`select id, source, external_id, url, company, company_logo, stage from jobs where owner_id = ${ownerId} order by id desc`;
}

/** For work that the worker does for everyone, without a session. */
export async function ownersWithJobs(): Promise<string[]> {
  return (await getDb()<{ owner_id: string }[]>`select distinct owner_id from jobs`).map((r) => r.owner_id);
}

/** Returns how many jobs got the logo. */
export async function setLogo(ids: number[], logo: string): Promise<number> {
  if (!ids.length) return 0;
  const ownerId = await currentOwnerId();
  const done = await getDb()`update jobs set company_logo = ${logo} where owner_id = ${ownerId} and id in ${getDb()(ids)}`;
  return done.count;
}

export async function setStage(id: number, stage: Stage, message?: string): Promise<JobRow | undefined> {
  if (!STAGES.includes(stage)) throw new Error(`Unknown stage ${stage}`);
  const ownerId = await currentOwnerId();
  const sql = getDb();
  return sql.begin(async (tx) => {
    const [job] = await tx<JobRow[]>`select * from jobs where owner_id = ${ownerId} and id = ${id} for update`;
    if (!job || job.stage === stage) return job;
    // Sent now only when it was not sent before. Back from a test or a rejection, a day nobody recorded stays unknown.
    const goesOut = stage === "applied" && !job.applied_at && ["new", "shortlisted", "ready", "skipped"].includes(job.stage);
    const appliedAt = goesOut ? new Date().toISOString() : job.applied_at;
    // A job taken out of Skipped is no longer filtered out; drop the old reason so it isn't shown as skipped.
    const filterReason = job.stage === "skipped" && stage !== "skipped" ? null : job.filter_reason;
    await tx`
      update jobs set stage = ${stage}, stage_updated_at = now(), applied_at = ${appliedAt}, filter_reason = ${filterReason}
      where owner_id = ${ownerId} and id = ${id}
    `;
    await tx`
      insert into events (owner_id, job_id, type, from_stage, to_stage, message)
      values (${ownerId}, ${id}, 'stage', ${job.stage}, ${stage}, ${message ?? null})
    `;
    const [updated] = await tx<JobRow[]>`select * from jobs where owner_id = ${ownerId} and id = ${id}`;
    return updated;
  });
}

/**
 * TrackJob takes a job off the to-review list by itself: too old, closed, or caught by a filter. The checks that decide
 * this read the jobs minutes earlier, so a job that was sent, or got its CV, meanwhile stays. True when it moved.
 */
export async function skipJob(id: number, reason: string, message: string): Promise<boolean> {
  const ownerId = await currentOwnerId();
  const done = await getDb()`
    with old as (
      select id, stage from jobs where owner_id = ${ownerId} and id = ${id} and stage in ('new', 'shortlisted') for update
    ), moved as (
      update jobs set stage = 'skipped', stage_updated_at = now(), filter_reason = ${reason}
      from old where jobs.id = old.id returning jobs.id, old.stage as was
    )
    insert into events (owner_id, job_id, type, from_stage, to_stage, message)
    select ${ownerId}, id, 'stage', was, 'skipped', ${message} from moved returning id`;
  return done.length > 0;
}

export async function saveMatch(id: number, match: Match): Promise<void> {
  await updateJob(id, { score: match.score, match_json: JSON.stringify(match), scored_at: new Date().toISOString() });
}

export function getMatch(job: Pick<JobRow, "match_json">): Match | null {
  return readMatch(job.match_json);
}

export async function deleteJob(id: number): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`delete from jobs where owner_id = ${ownerId} and id = ${id}`;
}

export async function latestDocument(jobId: number, kind: DocumentRow["kind"]): Promise<DocumentRow | undefined> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<DocumentRow[]>`
    select * from documents where owner_id = ${ownerId} and job_id = ${jobId} and kind = ${kind} order by id desc limit 1
  `;
  return row;
}

export async function listDocuments(jobId: number): Promise<DocumentRow[]> {
  const ownerId = await currentOwnerId();
  return getDb()<DocumentRow[]>`select * from documents where owner_id = ${ownerId} and job_id = ${jobId} order by id desc`;
}

export async function addDocument(doc: {
  job_id: number;
  kind: DocumentRow["kind"];
  title?: string | null;
  content: string;
  changes_json?: string | null;
  pdf_path?: string | null;
}): Promise<number> {
  const owner_id = await currentOwnerId();
  const sql = getDb();
  const [inserted] = await sql<{ id: number }[]>`
    insert into documents (owner_id, job_id, kind, title, content, changes_json, pdf_path)
    values (${owner_id}, ${doc.job_id}, ${doc.kind}, ${doc.title ?? null}, ${doc.content}, ${doc.changes_json ?? null}, ${doc.pdf_path ?? null})
    returning id
  `;
  return inserted.id;
}

export async function updateDocument(
  id: number,
  patch: { content?: string; pdf_path?: string | null; changes_json?: string | null },
): Promise<void> {
  const ownerId = await currentOwnerId();
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (!keys.length) return;
  const sql = getDb();
  await sql`update documents set ${sql(patch, ...keys)}, updated_at = now() where owner_id = ${ownerId} and id = ${id}`;
}

export async function getDocument(id: number): Promise<DocumentRow | undefined> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<DocumentRow[]>`select * from documents where owner_id = ${ownerId} and id = ${id}`;
  return row;
}

/** The PDF of the newest version per (job, kind), for many jobs in one query. Never an older one: that is not the CV to send. */
export async function latestPdfs(jobIds: number[]): Promise<Pick<DocumentRow, "job_id" | "kind" | "pdf_path">[]> {
  if (!jobIds.length) return [];
  const ownerId = await currentOwnerId();
  const sql = getDb();
  return sql<Pick<DocumentRow, "job_id" | "kind" | "pdf_path">[]>`
    select * from (
      select distinct on (job_id, kind) job_id, kind, pdf_path from documents
      where owner_id = ${ownerId} and job_id in ${sql(jobIds)} and kind in ('cv', 'cover_letter')
      order by job_id, kind, id desc
    ) newest where pdf_path is not null
  `;
}

export async function findDocumentByPdfPath(pdfPath: string): Promise<DocumentRow | undefined> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<DocumentRow[]>`
    select * from documents where owner_id = ${ownerId} and pdf_path = ${pdfPath} limit 1
  `;
  return row;
}

export async function listContacts(jobId: number): Promise<ContactRow[]> {
  const ownerId = await currentOwnerId();
  return getDb()<ContactRow[]>`select * from contacts where owner_id = ${ownerId} and job_id = ${jobId} order by id`;
}

export async function getContact(id: number): Promise<ContactRow | undefined> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<ContactRow[]>`select * from contacts where owner_id = ${ownerId} and id = ${id}`;
  return row;
}

export async function addContact(c: {
  job_id: number;
  name: string;
  title?: string | null;
  relation: string;
  linkedin_url?: string | null;
  profile_text?: string | null;
}): Promise<number> {
  const ownerId = await currentOwnerId();
  const [inserted] = await getDb()<{ id: number }[]>`
    insert into contacts (owner_id, job_id, name, title, relation, linkedin_url, profile_text)
    values (${ownerId}, ${c.job_id}, ${c.name}, ${c.title ?? null}, ${c.relation}, ${c.linkedin_url ?? null}, ${c.profile_text ?? null})
    returning id
  `;
  return inserted.id;
}

export async function updateContact(
  id: number,
  patch: Partial<Pick<ContactRow, "name" | "title" | "relation" | "linkedin_url" | "profile_text" | "thread_json" | "suggestions_json">>,
): Promise<void> {
  const ownerId = await currentOwnerId();
  const keys = Object.keys(patch) as (keyof typeof patch)[];
  if (!keys.length) return;
  const sql = getDb();
  await sql`update contacts set ${sql(patch, ...keys)}, updated_at = now() where owner_id = ${ownerId} and id = ${id}`;
}

export async function deleteContact(id: number): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`delete from contacts where owner_id = ${ownerId} and id = ${id}`;
}

export async function addEvent(jobId: number, type: EventRow["type"], message: string): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`insert into events (owner_id, job_id, type, message) values (${ownerId}, ${jobId}, ${type}, ${message})`;
}

/** The newest "Scoring failed: …" note, for runs that finished before the task kept its own error. */
export async function lastScoringError(): Promise<string | null> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<{ message: string }[]>`
    select message from events where owner_id = ${ownerId} and type = 'system' and message like 'Scoring failed:%'
    order by at desc, id desc limit 1`;
  return row?.message.replace(/^Scoring failed:\s*/, "") ?? null;
}

export async function listEvents(jobId: number): Promise<EventRow[]> {
  const ownerId = await currentOwnerId();
  return getDb()<EventRow[]>`select * from events where owner_id = ${ownerId} and job_id = ${jobId} order by at desc, id desc`;
}

/** The note of the last move to Dilewati, for skipped jobs without a filter reason. */
export async function skipNotes(jobIds: number[]): Promise<Map<number, string>> {
  if (!jobIds.length) return new Map();
  const ownerId = await currentOwnerId();
  const sql = getDb();
  const rows = await sql<{ job_id: number; message: string }[]>`
    select distinct on (job_id) job_id, message from events
    where owner_id = ${ownerId} and job_id in ${sql(jobIds)} and to_stage = 'skipped' and message is not null
    order by job_id, id desc`;
  return new Map(rows.map((r) => [r.job_id, r.message]));
}

export async function latestPrep(jobId: number): Promise<PrepRow | undefined> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<PrepRow[]>`select * from prep where owner_id = ${ownerId} and job_id = ${jobId} order by id desc limit 1`;
  return row;
}

export async function addPrep(jobId: number, stage: string, content: unknown): Promise<number> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<{ id: number }[]>`
    insert into prep (owner_id, job_id, stage, content) values (${ownerId}, ${jobId}, ${stage}, ${JSON.stringify(content)}) returning id
  `;
  return row.id;
}

export async function setPrepChecklist(prepId: number, done: number[]): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`update prep set checklist_done = ${JSON.stringify(done)} where owner_id = ${ownerId} and id = ${prepId}`;
}

export async function enqueueTask(type: TaskType, payload: Record<string, unknown> = {}): Promise<number> {
  const ownerId = await currentOwnerId();
  const encoded = JSON.stringify(payload);
  return getDb().begin(async (sql) => {
    // Two clicks at the same moment: the second waits here, and then finds the task of the first.
    await sql`select pg_advisory_xact_lock(hashtext(${`${ownerId} ${type} ${encoded}`}))`;
    const [duplicate] = await sql<{ id: number }[]>`
      select id from tasks where owner_id = ${ownerId} and type = ${type} and payload = ${encoded}
      and status in ('queued', 'running') limit 1
    `;
    if (duplicate) return duplicate.id;
    const [row] = await sql<{ id: number }[]>`
      insert into tasks (owner_id, type, payload) values (${ownerId}, ${type}, ${encoded}) returning id
    `;
    return row.id;
  });
}

/** Worker-only: atomically claims the oldest task across all owners. */
export async function claimTask(excludeTypes: TaskType[] = []): Promise<TaskRow | undefined> {
  const sql = getDb();
  return sql.begin(async (tx) => {
    const excluded = excludeTypes.length ? tx`and type not in ${tx(excludeTypes)}` : tx``;
    const [row] = await tx<TaskRow[]>`
      select * from tasks where status = 'queued' ${excluded} order by id for update skip locked limit 1
    `;
    if (!row) return undefined;
    const [claimed] = await tx<TaskRow[]>`
      update tasks set status = 'running', started_at = now() where id = ${row.id} returning *
    `;
    return claimed;
  });
}

export async function setTaskProgress(id: number, progress: string): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`update tasks set progress = ${progress} where owner_id = ${ownerId} and id = ${id}`;
}

export async function finishTask(id: number, result: unknown): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`
    update tasks set status = 'done', result = ${result == null ? null : JSON.stringify(result)}, finished_at = now()
    where owner_id = ${ownerId} and id = ${id}
  `;
}

export async function failTask(id: number, error: string): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`
    update tasks set status = 'failed', error = ${error.slice(0, 4000)}, finished_at = now()
    where owner_id = ${ownerId} and id = ${id}
  `;
}

export async function cancelTask(id: number): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`
    update tasks set status = 'cancelled', finished_at = now()
    where owner_id = ${ownerId} and id = ${id} and status = 'queued'
  `;
}

/** Interview material, a CV or a message for a job that is over would only cost AI time. Running work ends by itself. */
export async function cancelQueuedForJob(jobId: number): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`
    update tasks set status = 'cancelled', finished_at = now()
    where owner_id = ${ownerId} and status = 'queued' and type in ('prep', 'tailor', 'message', 'outreach')
    and (payload::jsonb ->> 'jobId')::integer = ${jobId}
  `;
}

/** Worker-only recovery across all owners. */
export async function requeueStaleTasks(): Promise<void> {
  await getDb()`update tasks set status = 'queued', started_at = null where status = 'running'`;
}

export async function listTasks(limit = 50): Promise<TaskRow[]> {
  const ownerId = await currentOwnerId();
  return getDb()<TaskRow[]>`select * from tasks where owner_id = ${ownerId} order by id desc limit ${limit}`;
}

/** The newest task of one type, e.g. the last AI rating run. */
export async function lastTask(type: TaskRow["type"]): Promise<TaskRow | null> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<TaskRow[]>`select * from tasks where owner_id = ${ownerId} and type = ${type} order by id desc limit 1`;
  return row ?? null;
}

export async function activeTasksForJob(jobId: number): Promise<TaskRow[]> {
  const ownerId = await currentOwnerId();
  return getDb()<TaskRow[]>`
    select * from tasks where owner_id = ${ownerId} and status in ('queued', 'running')
    and ((payload::jsonb ->> 'jobId')::integer = ${jobId} or payload::jsonb -> 'jobIds' @> to_jsonb(${jobId}::integer)) order by id
  `;
}

export async function listAnswers(): Promise<AnswerRow[]> {
  const ownerId = await currentOwnerId();
  return getDb()<AnswerRow[]>`select * from answers where owner_id = ${ownerId} order by question`;
}

export async function upsertAnswer(a: { id?: number; question: string; answer: string; tags?: string }): Promise<void> {
  const ownerId = await currentOwnerId();
  if (a.id) {
    await getDb()`
      update answers set question = ${a.question}, answer = ${a.answer}, tags = ${a.tags ?? null}, updated_at = now()
      where owner_id = ${ownerId} and id = ${a.id}
    `;
  } else {
    await getDb()`
      insert into answers (owner_id, question, answer, tags) values (${ownerId}, ${a.question}, ${a.answer}, ${a.tags ?? null})
    `;
  }
}

export async function deleteAnswer(id: number): Promise<void> {
  const ownerId = await currentOwnerId();
  await getDb()`delete from answers where owner_id = ${ownerId} and id = ${id}`;
}

export async function stageCounts(): Promise<Record<Stage, number>> {
  const ownerId = await currentOwnerId();
  const rows = await getDb()<{ stage: Stage; n: string }[]>`select stage, count(*) n from jobs where owner_id = ${ownerId} group by stage`;
  const out = Object.fromEntries(STAGES.map((stage) => [stage, 0])) as Record<Stage, number>;
  for (const row of rows) out[row.stage] = Number(row.n);
  return out;
}

/**
 * The one place that counts applications, for Hari ini, Analitik and `tj stats`.
 * Sent = has an applied date, or is at a stage you only reach by applying. A rejection counts as sent.
 */
export async function applicationTotals() {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<{ sent: number; replied: number; advanced: number; interview: number; offer: number }[]>`
    with sent as (
      select stage from jobs where owner_id = ${ownerId} and (applied_at is not null
        or stage in ('applied','screening','assessment','interview_hr','interview_user','interview_final','offer','accepted','rejected'))
    )
    select count(*)::int as sent,
      count(*) filter (where stage in ('screening','assessment','interview_hr','interview_user','interview_final','offer','accepted','rejected'))::int as replied,
      count(*) filter (where stage in ('screening','assessment','interview_hr','interview_user','interview_final','offer','accepted'))::int as advanced,
      count(*) filter (where stage in ('interview_hr','interview_user','interview_final','offer','accepted'))::int as interview,
      count(*) filter (where stage in ('offer','accepted'))::int as offer
    from sent`;
  return row;
}

export async function followUpsDue(days: number): Promise<JobRow[]> {
  const ownerId = await currentOwnerId();
  const sql = getDb();
  return sql<JobRow[]>`
    select * from jobs where owner_id = ${ownerId} and stage in ${sql(ACTIVE_STAGES)} and (
      (next_action_at is not null and next_action_at <= now() + interval '1 day')
      or (next_action_at is null and stage = 'applied' and stage_updated_at <= now() - (${days} * interval '1 day'))
    ) order by coalesce(next_action_at, stage_updated_at)
  `;
}

export async function upcomingInterviews(): Promise<JobRow[]> {
  const ownerId = await currentOwnerId();
  const sql = getDb();
  return sql<JobRow[]>`
    select * from jobs where owner_id = ${ownerId} and stage in ${sql(ACTIVE_STAGES)} and interview_at is not null
    and interview_at >= now() - interval '1 day' order by interview_at limit 10
  `;
}

export async function skillGaps(minScore = 40, limit = 15): Promise<{ skill: string; count: number }[]> {
  const ownerId = await currentOwnerId();
  const rows = await getDb()<{ match_json: string }[]>`
    select match_json from jobs where owner_id = ${ownerId} and match_json is not null and score >= ${minScore}
  `;
  const counts = new Map<string, { skill: string; count: number }>();
  for (const row of rows) {
    for (const skill of readMatch(row.match_json)?.missingSkills ?? []) {
      const key = skill.trim().toLowerCase();
      if (!key) continue;
      const current = counts.get(key) ?? { skill: skill.trim(), count: 0 };
      current.count++;
      counts.set(key, current);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

export interface QueryStat {
  query: string;
  jobs: number;
  skipped: number;
  scored: number;
  avgScore: number | null;
  maxScore: number | null;
  good: number;
}

/** Per keyword and place. How far back a run looked, and whether it used your login, are part of `search_query` but not of the keyword. */
export async function queryStats(shortlistMinScore: number): Promise<QueryStat[]> {
  const ownerId = await currentOwnerId();
  const rows = await getDb()<Array<Record<string, string | number | null>>>`
    select regexp_replace(search_query, ' · (past \\d+h|signed in)$', '') query, count(*) jobs,
      count(*) filter (where stage = 'skipped') skipped,
      count(score) scored, round(avg(score)) "avgScore", max(score) "maxScore",
      count(*) filter (where score >= ${shortlistMinScore}) good
    from jobs where owner_id = ${ownerId} and search_query is not null group by 1
  `;
  return rows.map((row) => ({
    query: String(row.query), jobs: Number(row.jobs), skipped: Number(row.skipped), scored: Number(row.scored),
    avgScore: row.avgScore == null ? null : Number(row.avgScore), maxScore: row.maxScore == null ? null : Number(row.maxScore),
    good: Number(row.good),
  }));
}

export interface SourceStat {
  source: string;
  jobs: number;
  skipped: number;
  scored: number;
  avgScore: number | null;
  maxScore: number | null;
  good: number;
  lastSeen: string | null;
}

export async function sourceStats(shortlistMinScore: number): Promise<SourceStat[]> {
  const ownerId = await currentOwnerId();
  const rows = await getDb()<Array<Record<string, string | number | null>>>`
    select source, count(*) jobs,
      count(*) filter (where stage = 'skipped') skipped,
      count(score) scored, round(avg(score)) "avgScore", max(score) "maxScore",
      count(*) filter (where score >= ${shortlistMinScore}) good, max(scraped_at) "lastSeen"
    from jobs where owner_id = ${ownerId} group by source order by jobs desc
  `;
  return rows.map((row) => ({
    source: String(row.source), jobs: Number(row.jobs), skipped: Number(row.skipped), scored: Number(row.scored),
    avgScore: row.avgScore == null ? null : Number(row.avgScore), maxScore: row.maxScore == null ? null : Number(row.maxScore),
    good: Number(row.good), lastSeen: row.lastSeen == null ? null : String(row.lastSeen),
  }));
}

/** Sent, rejected and moved-on applications per source, counted like `applicationTotals`. */
export async function sourceOutcomes(): Promise<{ source: string; sent: number; rejected: number; advanced: number }[]> {
  const ownerId = await currentOwnerId();
  return getDb()<{ source: string; sent: number; rejected: number; advanced: number }[]>`
    select source, count(*)::int as sent,
      count(*) filter (where stage = 'rejected')::int as rejected,
      count(*) filter (where stage in ('screening','assessment','interview_hr','interview_user','interview_final','offer','accepted'))::int as advanced
    from jobs where owner_id = ${ownerId} and (applied_at is not null
      or stage in ('applied','screening','assessment','interview_hr','interview_user','interview_final','offer','accepted','rejected'))
    group by source order by sent desc
  `;
}

/** When each application was sent, oldest first. Applications without a date are not in it. */
export async function appliedDates(): Promise<string[]> {
  const ownerId = await currentOwnerId();
  const rows = await getDb()<{ applied_at: string }[]>`
    select applied_at from jobs where owner_id = ${ownerId} and applied_at is not null order by applied_at
  `;
  return rows.map((r) => r.applied_at);
}

/** Worker-only settings scan used to maintain one cron per signed-up owner. */
export async function listAutomationSettings(): Promise<{ owner_id: string; value: string }[]> {
  return getDb()<{ owner_id: string; value: string }[]>`select owner_id, value from settings where key = 'automation'`;
}
