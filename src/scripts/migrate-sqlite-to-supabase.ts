import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";
import postgres from "postgres";
import { encryptSecret } from "../lib/secret";

type Row = Record<string, unknown>;

nextEnv.loadEnvConfig(process.cwd());

const databaseUrl = process.env.SUPABASE_DATABASE_URL?.trim();
const ownerId = process.env.TRACKJOB_MIGRATION_OWNER_ID?.trim();
const sqliteFile = path.resolve(process.env.TRACKJOB_SQLITE_FILE ?? path.join(process.cwd(), "data", "trackjob.db"));

if (!databaseUrl) throw new Error("SUPABASE_DATABASE_URL is required.");
if (!ownerId) throw new Error("TRACKJOB_MIGRATION_OWNER_ID is required. Copy your Supabase Auth user UUID.");
if (!fs.existsSync(sqliteFile)) throw new Error(`SQLite file not found: ${sqliteFile}`);

const sql = postgres(databaseUrl, { prepare: false, ssl: databaseUrl.includes("localhost") ? false : "require" });

function readTable(table: string): Row[] {
  const output = execFileSync("sqlite3", ["-json", sqliteFile, `select * from ${table}`], { encoding: "utf8", maxBuffer: 100 * 1024 * 1024 });
  return output.trim() ? JSON.parse(output) as Row[] : [];
}

function nullable(value: unknown): unknown {
  return value === "" || value === undefined ? null : value;
}

function remapPayload(payload: unknown, jobs: Map<number, number>, documents: Map<number, number>): string {
  try {
    const parsed = JSON.parse(String(payload ?? "{}")) as Record<string, unknown>;
    if (typeof parsed.jobId === "number") parsed.jobId = jobs.get(parsed.jobId) ?? parsed.jobId;
    if (typeof parsed.docId === "number") parsed.docId = documents.get(parsed.docId) ?? parsed.docId;
    return JSON.stringify(parsed);
  } catch {
    return "{}";
  }
}

try {
  const [user] = await sql`select id from auth.users where id = ${ownerId}::uuid`;
  if (!user) throw new Error(`Supabase Auth user not found: ${ownerId}. Sign in once with Google, then copy its UUID.`);

  const [existing] = await sql<{ n: string }[]>`
    select (
      (select count(*) from settings where owner_id = ${ownerId}) +
      (select count(*) from jobs where owner_id = ${ownerId}) +
      (select count(*) from answers where owner_id = ${ownerId})
    ) n
  `;
  if (Number(existing.n) > 0) throw new Error("Target account already has TrackJob data. Migration stopped without changing anything.");

  const tables = {
    settings: readTable("settings"), jobs: readTable("jobs"), documents: readTable("documents"),
    events: readTable("events"), prep: readTable("prep"), tasks: readTable("tasks"), answers: readTable("answers"),
  };

  await sql.begin(async (tx) => {
    for (const row of tables.settings) {
      const key = String(row.key);
      const value = key === "llm_api_key" && String(row.value).trim() ? encryptSecret(String(row.value)) : String(row.value);
      await tx`
        insert into settings (owner_id, key, value, updated_at)
        values (${ownerId}, ${key}, ${value}, ${nullable(row.updated_at) as string | null})
      `;
    }

    const jobIds = new Map<number, number>();
    for (const row of tables.jobs) {
      const [inserted] = await tx<{ id: number }[]>`
        insert into jobs (
          owner_id, source, external_id, url, apply_type, title, company, company_url, company_logo, location,
          employment_type, seniority, industries, job_function, description_html, description_text, posted_at,
          applicants, salary, search_query, scraped_at, score, match_json, scored_at, filter_reason, stage,
          stage_updated_at, applied_at, interview_at, next_action_at, next_action_note, notes, contact_name,
          contact_email, salary_offer, starred
        ) values (
          ${ownerId}, ${row.source as string}, ${row.external_id as string}, ${row.url as string}, ${row.apply_type as string},
          ${row.title as string}, ${row.company as string}, ${nullable(row.company_url) as string | null},
          ${nullable(row.company_logo) as string | null}, ${nullable(row.location) as string | null},
          ${nullable(row.employment_type) as string | null}, ${nullable(row.seniority) as string | null},
          ${nullable(row.industries) as string | null}, ${nullable(row.job_function) as string | null},
          ${nullable(row.description_html) as string | null}, ${nullable(row.description_text) as string | null},
          ${nullable(row.posted_at) as string | null}, ${nullable(row.applicants) as string | null},
          ${nullable(row.salary) as string | null}, ${nullable(row.search_query) as string | null},
          ${row.scraped_at as string}, ${nullable(row.score) as number | null}, ${nullable(row.match_json) as string | null},
          ${nullable(row.scored_at) as string | null}, ${nullable(row.filter_reason) as string | null}, ${row.stage as string},
          ${row.stage_updated_at as string}, ${nullable(row.applied_at) as string | null},
          ${nullable(row.interview_at) as string | null}, ${nullable(row.next_action_at) as string | null},
          ${nullable(row.next_action_note) as string | null}, ${nullable(row.notes) as string | null},
          ${nullable(row.contact_name) as string | null}, ${nullable(row.contact_email) as string | null},
          ${nullable(row.salary_offer) as string | null}, ${Number(row.starred ?? 0)}
        ) returning id
      `;
      jobIds.set(Number(row.id), inserted.id);
    }

    const documentIds = new Map<number, number>();
    for (const row of tables.documents) {
      const [inserted] = await tx<{ id: number }[]>`
        insert into documents (owner_id, job_id, kind, title, content, changes_json, pdf_path, created_at, updated_at)
        values (${ownerId}, ${jobIds.get(Number(row.job_id))!}, ${row.kind as string}, ${nullable(row.title) as string | null},
          ${row.content as string}, ${nullable(row.changes_json) as string | null}, ${nullable(row.pdf_path) as string | null},
          ${row.created_at as string}, ${row.updated_at as string}) returning id
      `;
      documentIds.set(Number(row.id), inserted.id);
    }

    for (const row of tables.events) {
      await tx`
        insert into events (owner_id, job_id, type, from_stage, to_stage, message, at)
        values (${ownerId}, ${jobIds.get(Number(row.job_id))!}, ${row.type as string}, ${nullable(row.from_stage) as string | null},
          ${nullable(row.to_stage) as string | null}, ${nullable(row.message) as string | null}, ${row.at as string})
      `;
    }
    for (const row of tables.prep) {
      await tx`
        insert into prep (owner_id, job_id, stage, content, checklist_done, created_at)
        values (${ownerId}, ${jobIds.get(Number(row.job_id))!}, ${row.stage as string}, ${row.content as string},
          ${row.checklist_done as string}, ${row.created_at as string})
      `;
    }
    for (const row of tables.tasks) {
      await tx`
        insert into tasks (owner_id, type, payload, status, progress, result, error, created_at, started_at, finished_at)
        values (${ownerId}, ${row.type as string}, ${remapPayload(row.payload, jobIds, documentIds)},
          ${row.status === "running" ? "queued" : row.status as string}, ${nullable(row.progress) as string | null},
          ${nullable(row.result) as string | null}, ${nullable(row.error) as string | null}, ${row.created_at as string},
          ${row.status === "running" ? null : nullable(row.started_at) as string | null}, ${nullable(row.finished_at) as string | null})
      `;
    }
    for (const row of tables.answers) {
      await tx`
        insert into answers (owner_id, question, answer, tags, updated_at)
        values (${ownerId}, ${row.question as string}, ${row.answer as string}, ${nullable(row.tags) as string | null}, ${row.updated_at as string})
      `;
    }
  });

  console.log(`Migrated ${tables.jobs.length} jobs, ${tables.documents.length} documents, ${tables.events.length} events, ${tables.tasks.length} tasks, and ${tables.answers.length} answers.`);
} finally {
  await sql.end({ timeout: 5 });
}
