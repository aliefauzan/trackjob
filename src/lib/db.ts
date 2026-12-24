import path from "node:path";
import postgres from "postgres";

export const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.TRACKJOB_DATA_DIR ?? path.join(process.cwd(), "data"));
export const CV_DIR = path.join(DATA_DIR, "cv");
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
export const BROWSER_PROFILE_DIR = path.join(DATA_DIR, "browser-profile");

declare global {
  var __trackjobSql: ReturnType<typeof postgres> | undefined;
}

/** Supabase Postgres connection. Use its transaction-pooler URL in production. */
export function getDb() {
  const databaseUrl = process.env.SUPABASE_DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error("SUPABASE_DATABASE_URL is required. Add the Supabase pooler URL to .env.local.");
  if (!globalThis.__trackjobSql) {
    globalThis.__trackjobSql = postgres(databaseUrl, {
      max: Number(process.env.SUPABASE_DB_POOL_SIZE ?? 5),
      idle_timeout: 20,
      connect_timeout: 15,
      // Seconds between attempts. The default grows to 20, so pages stayed slow long after Docker was back.
      backoff: (attempt: number) => Math.min(2, attempt / 2),
      prepare: false,
      ssl: databaseUrl.includes("localhost") || databaseUrl.includes("127.0.0.1") ? false : "require",
      types: {
        trackjobDate: {
          to: 1184,
          from: [1082, 1114, 1184],
          serialize: (value: string | Date) => (value instanceof Date ? value : new Date(value)).toISOString(),
          parse: (value: string) => new Date(value).toISOString(),
        },
      },
    });
  }
  return globalThis.__trackjobSql;
}

export async function closeDb(): Promise<void> {
  await globalThis.__trackjobSql?.end({ timeout: 5 });
  globalThis.__trackjobSql = undefined;
}

export function nowIso(): string {
  return new Date().toISOString();
}
