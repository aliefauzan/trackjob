import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.TRACKJOB_DATA_DIR ?? path.join(process.cwd(), "data"));
export const CV_DIR = path.join(DATA_DIR, "cv");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
export const BROWSER_PROFILE_DIR = path.join(DATA_DIR, "browser-profile");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  url TEXT NOT NULL,
  apply_type TEXT NOT NULL DEFAULT 'unknown',
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  company_url TEXT,
  company_logo TEXT,
  location TEXT,
  employment_type TEXT,
  seniority TEXT,
  industries TEXT,
  job_function TEXT,
  description_html TEXT,
  description_text TEXT,
  posted_at TEXT,
  applicants TEXT,
  salary TEXT,
  search_query TEXT,
  scraped_at TEXT NOT NULL DEFAULT (datetime('now')),
  score INTEGER,
  match_json TEXT,
  scored_at TEXT,
  filter_reason TEXT,
  stage TEXT NOT NULL DEFAULT 'new',
  stage_updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  applied_at TEXT,
  interview_at TEXT,
  next_action_at TEXT,
  next_action_note TEXT,
  notes TEXT,
  contact_name TEXT,
  contact_email TEXT,
  salary_offer TEXT,
  starred INTEGER NOT NULL DEFAULT 0,
  UNIQUE(source, external_id)
);
CREATE INDEX IF NOT EXISTS idx_jobs_stage ON jobs(stage);
CREATE INDEX IF NOT EXISTS idx_jobs_score ON jobs(score);
CREATE INDEX IF NOT EXISTS idx_jobs_dedupe ON jobs(lower(company), lower(title));

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT,
  content TEXT NOT NULL,
  changes_json TEXT,
  pdf_path TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_documents_job ON documents(job_id, kind);

CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  from_stage TEXT,
  to_stage TEXT,
  message TEXT,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_job ON events(job_id, at);

CREATE TABLE IF NOT EXISTS prep (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  content TEXT NOT NULL,
  checklist_done TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_prep_job ON prep(job_id);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  payload TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'queued',
  progress TEXT,
  result TEXT,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status, id);

CREATE TABLE IF NOT EXISTS answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  tags TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

declare global {
  var __trackjobDb: Database.Database | undefined;
}

function open(): Database.Database {
  for (const dir of [DATA_DIR, CV_DIR, UPLOAD_DIR]) fs.mkdirSync(dir, { recursive: true });
  const db = new Database(path.join(DATA_DIR, "trackjob.db"));
  // Web server and worker share this file; WAL + busy timeout keeps them from tripping over each other.
  db.pragma("journal_mode = WAL");
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA);
  return db;
}

/** Singleton that survives Next.js hot reloads in dev. */
export function getDb(): Database.Database {
  if (!globalThis.__trackjobDb) globalThis.__trackjobDb = open();
  return globalThis.__trackjobDb;
}

export function nowIso(): string {
  return new Date().toISOString();
}
