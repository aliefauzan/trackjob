import { getDb } from "./db";
import { safeJson } from "./settings";
import {
  ACTIVE_STAGES,
  STAGES,
  type AnswerRow,
  type DocumentRow,
  type EventRow,
  type JobRow,
  type Match,
  type PrepRow,
  type Stage,
  type TaskRow,
  type TaskType,
} from "./types";

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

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
}

const JOB_COLUMNS = [
  "source",
  "external_id",
  "url",
  "apply_type",
  "title",
  "company",
  "company_url",
  "company_logo",
  "location",
  "employment_type",
  "seniority",
  "industries",
  "job_function",
  "description_html",
  "description_text",
  "posted_at",
  "applicants",
  "salary",
  "search_query",
  "filter_reason",
  "stage",
] as const;

/** Insert a job; returns the new id, or null if it already existed. */
export function insertJob(job: NewJob): number | null {
  const values = JOB_COLUMNS.map((c) => {
    const v = (job as unknown as Record<string, unknown>)[c];
    if (c === "apply_type") return v ?? "unknown";
    if (c === "stage") return v ?? (job.filter_reason ? "skipped" : "new");
    return v ?? null;
  });
  const res = getDb()
    .prepare(
      `INSERT OR IGNORE INTO jobs (${JOB_COLUMNS.join(",")}) VALUES (${JOB_COLUMNS.map(() => "?").join(",")})`,
    )
    .run(...values);
  if (res.changes === 0) return null;
  const id = Number(res.lastInsertRowid);
  addEvent(id, "system", job.filter_reason ? `Auto-skipped: ${job.filter_reason}` : `Found via ${job.source}`);
  return id;
}

export function jobExists(source: string, externalId: string): boolean {
  return !!getDb().prepare("SELECT 1 FROM jobs WHERE source = ? AND external_id = ?").get(source, externalId);
}

/** Same company + title already tracked (LinkedIn reposts the same role under new ids). */
export function findDuplicate(company: string, title: string): JobRow | undefined {
  return getDb()
    .prepare("SELECT * FROM jobs WHERE lower(company) = lower(?) AND lower(title) = lower(?) LIMIT 1")
    .get(company, title) as JobRow | undefined;
}

export function getJob(id: number): JobRow | undefined {
  return getDb().prepare("SELECT * FROM jobs WHERE id = ?").get(id) as JobRow | undefined;
}

export interface JobFilter {
  stages?: Stage[];
  minScore?: number;
  q?: string;
  unscoredOnly?: boolean;
  sort?: "score" | "recent" | "posted";
  limit?: number;
}

export function listJobs(f: JobFilter = {}): JobRow[] {
  const where: string[] = [];
  const params: unknown[] = [];
  if (f.stages?.length) {
    where.push(`stage IN (${f.stages.map(() => "?").join(",")})`);
    params.push(...f.stages);
  }
  if (f.minScore != null) {
    where.push("score >= ?");
    params.push(f.minScore);
  }
  if (f.unscoredOnly) where.push("score IS NULL");
  if (f.q) {
    where.push("(title LIKE ? OR company LIKE ? OR location LIKE ?)");
    params.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`);
  }
  const order =
    f.sort === "recent"
      ? "scraped_at DESC"
      : f.sort === "posted"
        ? "posted_at DESC NULLS LAST"
        : "score DESC NULLS LAST, scraped_at DESC";
  const sql = `SELECT * FROM jobs ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY starred DESC, ${order} LIMIT ?`;
  params.push(f.limit ?? 300);
  return getDb().prepare(sql).all(...params) as JobRow[];
}

export function updateJob(id: number, patch: Partial<Omit<JobRow, "id">>) {
  const keys = Object.keys(patch);
  if (!keys.length) return;
  getDb()
    .prepare(`UPDATE jobs SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`)
    .run(...keys.map((k) => (patch as Record<string, unknown>)[k] ?? null), id);
}

export function setStage(id: number, stage: Stage, message?: string) {
  if (!STAGES.includes(stage)) throw new Error(`Unknown stage ${stage}`);
  const job = getJob(id);
  if (!job || job.stage === stage) return job;
  const patch: Partial<JobRow> = { stage, stage_updated_at: new Date().toISOString() };
  if (stage === "applied" && !job.applied_at) patch.applied_at = new Date().toISOString();
  updateJob(id, patch);
  getDb()
    .prepare("INSERT INTO events (job_id, type, from_stage, to_stage, message) VALUES (?, 'stage', ?, ?, ?)")
    .run(id, job.stage, stage, message ?? null);
  return getJob(id);
}

export function saveMatch(id: number, match: Match) {
  updateJob(id, { score: match.score, match_json: JSON.stringify(match), scored_at: new Date().toISOString() });
}

export function getMatch(job: Pick<JobRow, "match_json">): Match | null {
  return (safeJson(job.match_json) as Match | null) ?? null;
}

export function deleteJob(id: number) {
  getDb().prepare("DELETE FROM jobs WHERE id = ?").run(id);
}

// ---------------------------------------------------------------------------
// Documents (tailored CV, cover letter, messages)
// ---------------------------------------------------------------------------

export function latestDocument(jobId: number, kind: DocumentRow["kind"]): DocumentRow | undefined {
  return getDb()
    .prepare("SELECT * FROM documents WHERE job_id = ? AND kind = ? ORDER BY id DESC LIMIT 1")
    .get(jobId, kind) as DocumentRow | undefined;
}

export function listDocuments(jobId: number): DocumentRow[] {
  return getDb().prepare("SELECT * FROM documents WHERE job_id = ? ORDER BY id DESC").all(jobId) as DocumentRow[];
}

export function addDocument(doc: {
  job_id: number;
  kind: DocumentRow["kind"];
  title?: string | null;
  content: string;
  changes_json?: string | null;
  pdf_path?: string | null;
}): number {
  const res = getDb()
    .prepare("INSERT INTO documents (job_id, kind, title, content, changes_json, pdf_path) VALUES (?, ?, ?, ?, ?, ?)")
    .run(doc.job_id, doc.kind, doc.title ?? null, doc.content, doc.changes_json ?? null, doc.pdf_path ?? null);
  return Number(res.lastInsertRowid);
}

export function updateDocument(id: number, patch: { content?: string; pdf_path?: string | null }) {
  const doc = getDb().prepare("SELECT * FROM documents WHERE id = ?").get(id) as DocumentRow | undefined;
  if (!doc) return;
  getDb()
    .prepare("UPDATE documents SET content = ?, pdf_path = ?, updated_at = datetime('now') WHERE id = ?")
    .run(patch.content ?? doc.content, patch.pdf_path === undefined ? doc.pdf_path : patch.pdf_path, id);
}

export function getDocument(id: number): DocumentRow | undefined {
  return getDb().prepare("SELECT * FROM documents WHERE id = ?").get(id) as DocumentRow | undefined;
}

// ---------------------------------------------------------------------------
// Events (timeline)
// ---------------------------------------------------------------------------

export function addEvent(jobId: number, type: EventRow["type"], message: string) {
  getDb().prepare("INSERT INTO events (job_id, type, message) VALUES (?, ?, ?)").run(jobId, type, message);
}

export function listEvents(jobId: number): EventRow[] {
  return getDb().prepare("SELECT * FROM events WHERE job_id = ? ORDER BY at DESC, id DESC").all(jobId) as EventRow[];
}

// ---------------------------------------------------------------------------
// Interview prep
// ---------------------------------------------------------------------------

export function latestPrep(jobId: number): PrepRow | undefined {
  return getDb().prepare("SELECT * FROM prep WHERE job_id = ? ORDER BY id DESC LIMIT 1").get(jobId) as
    | PrepRow
    | undefined;
}

export function addPrep(jobId: number, stage: string, content: unknown): number {
  const res = getDb()
    .prepare("INSERT INTO prep (job_id, stage, content) VALUES (?, ?, ?)")
    .run(jobId, stage, JSON.stringify(content));
  return Number(res.lastInsertRowid);
}

export function setPrepChecklist(prepId: number, done: number[]) {
  getDb().prepare("UPDATE prep SET checklist_done = ? WHERE id = ?").run(JSON.stringify(done), prepId);
}

// ---------------------------------------------------------------------------
// Task queue (web enqueues, worker executes)
// ---------------------------------------------------------------------------

export function enqueueTask(type: TaskType, payload: Record<string, unknown> = {}): number {
  // Avoid stacking identical work (e.g. double-clicking "Tailor").
  const dup = getDb()
    .prepare("SELECT id FROM tasks WHERE type = ? AND payload = ? AND status IN ('queued','running') LIMIT 1")
    .get(type, JSON.stringify(payload)) as { id: number } | undefined;
  if (dup) return dup.id;
  const res = getDb()
    .prepare("INSERT INTO tasks (type, payload) VALUES (?, ?)")
    .run(type, JSON.stringify(payload));
  return Number(res.lastInsertRowid);
}

/** Atomically claim the oldest queued task, skipping types the worker is already busy with. */
export function claimTask(excludeTypes: TaskType[] = []): TaskRow | undefined {
  const db = getDb();
  return db.transaction(() => {
    const row = db
      .prepare(
        `SELECT * FROM tasks WHERE status = 'queued' ${
          excludeTypes.length ? `AND type NOT IN (${excludeTypes.map(() => "?").join(",")})` : ""
        } ORDER BY id LIMIT 1`,
      )
      .get(...excludeTypes) as TaskRow | undefined;
    if (!row) return undefined;
    db.prepare("UPDATE tasks SET status = 'running', started_at = datetime('now') WHERE id = ?").run(row.id);
    return { ...row, status: "running" as const };
  })();
}

export function setTaskProgress(id: number, progress: string) {
  getDb().prepare("UPDATE tasks SET progress = ? WHERE id = ?").run(progress, id);
}

export function finishTask(id: number, result: unknown) {
  getDb()
    .prepare("UPDATE tasks SET status = 'done', result = ?, finished_at = datetime('now') WHERE id = ?")
    .run(result == null ? null : JSON.stringify(result), id);
}

export function failTask(id: number, error: string) {
  getDb()
    .prepare("UPDATE tasks SET status = 'failed', error = ?, finished_at = datetime('now') WHERE id = ?")
    .run(error.slice(0, 4000), id);
}

export function cancelTask(id: number) {
  getDb().prepare("UPDATE tasks SET status = 'cancelled', finished_at = datetime('now') WHERE id = ? AND status = 'queued'").run(id);
}

/** Tasks left "running" by a crashed worker go back to the queue on startup. */
export function requeueStaleTasks() {
  getDb().prepare("UPDATE tasks SET status = 'queued', started_at = NULL WHERE status = 'running'").run();
}

export function listTasks(limit = 50): TaskRow[] {
  return getDb().prepare("SELECT * FROM tasks ORDER BY id DESC LIMIT ?").all(limit) as TaskRow[];
}

export function activeTasksForJob(jobId: number): TaskRow[] {
  return getDb()
    .prepare(
      "SELECT * FROM tasks WHERE status IN ('queued','running') AND json_extract(payload, '$.jobId') = ? ORDER BY id",
    )
    .all(jobId) as TaskRow[];
}

export function countActiveTasks(): number {
  return (getDb().prepare("SELECT count(*) n FROM tasks WHERE status IN ('queued','running')").get() as { n: number }).n;
}

export function countAppliesToday(): number {
  return (
    getDb()
      .prepare("SELECT count(*) n FROM tasks WHERE type = 'apply' AND date(created_at, 'localtime') = date('now', 'localtime')")
      .get() as { n: number }
  ).n;
}

// ---------------------------------------------------------------------------
// Answer bank (screening questions)
// ---------------------------------------------------------------------------

export function listAnswers(): AnswerRow[] {
  return getDb().prepare("SELECT * FROM answers ORDER BY question").all() as AnswerRow[];
}

export function upsertAnswer(a: { id?: number; question: string; answer: string; tags?: string }) {
  if (a.id) {
    getDb()
      .prepare("UPDATE answers SET question = ?, answer = ?, tags = ?, updated_at = datetime('now') WHERE id = ?")
      .run(a.question, a.answer, a.tags ?? null, a.id);
  } else {
    getDb().prepare("INSERT INTO answers (question, answer, tags) VALUES (?, ?, ?)").run(a.question, a.answer, a.tags ?? null);
  }
}

export function deleteAnswer(id: number) {
  getDb().prepare("DELETE FROM answers WHERE id = ?").run(id);
}

// ---------------------------------------------------------------------------
// Stats for the dashboard
// ---------------------------------------------------------------------------

export function stageCounts(): Record<Stage, number> {
  const rows = getDb().prepare("SELECT stage, count(*) n FROM jobs GROUP BY stage").all() as {
    stage: Stage;
    n: number;
  }[];
  const out = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
  for (const r of rows) out[r.stage] = r.n;
  return out;
}

/** Applications that reached each stage at least once (from the event log), for the funnel. */
export function funnel() {
  const reached = (stages: string[]) =>
    (
      getDb()
        .prepare(
          `SELECT count(DISTINCT job_id) n FROM events WHERE type = 'stage' AND to_stage IN (${stages
            .map(() => "?")
            .join(",")})`,
        )
        .get(...stages) as { n: number }
    ).n;
  return {
    applied: reached(["applied"]),
    responded: reached(["screening", "assessment", "interview_hr", "interview_user", "interview_final", "offer", "rejected"]),
    interview: reached(["interview_hr", "interview_user", "interview_final"]),
    offer: reached(["offer", "accepted"]),
  };
}

export function followUpsDue(days: number): JobRow[] {
  return getDb()
    .prepare(
      `SELECT * FROM jobs WHERE stage IN (${ACTIVE_STAGES.map(() => "?").join(",")})
       AND (
         (next_action_at IS NOT NULL AND next_action_at <= datetime('now', '+1 day'))
         OR (next_action_at IS NULL AND stage = 'applied' AND stage_updated_at <= datetime('now', ?))
       )
       ORDER BY coalesce(next_action_at, stage_updated_at)`,
    )
    .all(...ACTIVE_STAGES, `-${days} days`) as JobRow[];
}

export function upcomingInterviews(): JobRow[] {
  return getDb()
    .prepare("SELECT * FROM jobs WHERE interview_at IS NOT NULL AND interview_at >= datetime('now', '-1 day') ORDER BY interview_at LIMIT 10")
    .all() as JobRow[];
}

/** Most-requested skills you don't have, across scored jobs worth caring about. */
export function skillGaps(minScore = 40, limit = 15): { skill: string; count: number }[] {
  const rows = getDb()
    .prepare("SELECT match_json FROM jobs WHERE match_json IS NOT NULL AND score >= ?")
    .all(minScore) as { match_json: string }[];
  const counts = new Map<string, { skill: string; count: number }>();
  for (const r of rows) {
    const m = safeJson(r.match_json) as Match | null;
    for (const s of m?.missingSkills ?? []) {
      const key = s.trim().toLowerCase();
      if (!key) continue;
      const cur = counts.get(key) ?? { skill: s.trim(), count: 0 };
      cur.count++;
      counts.set(key, cur);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}
