import { getDb } from "./db";
import { configSchemas, type ConfigKey, type ConfigOf } from "./config";
import { cvSchema, type Cv } from "./types";

export function getConfig<K extends ConfigKey>(key: K): ConfigOf<K> {
  const row = getDb().prepare("SELECT value FROM settings WHERE key = ?").get(key) as
    | { value: string }
    | undefined;
  const raw = row ? safeJson(row.value) : {};
  const parsed = configSchemas[key].safeParse(raw ?? {});
  // A bad stored value should never brick the app: fall back to defaults.
  return (parsed.success ? parsed.data : configSchemas[key].parse({})) as ConfigOf<K>;
}

export function setConfig<K extends ConfigKey>(key: K, value: unknown): ConfigOf<K> {
  const parsed = configSchemas[key].parse(value) as ConfigOf<K>;
  getDb()
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(key, JSON.stringify(parsed));
  return parsed;
}

export interface MasterProfile {
  cv: Cv | null;
  rawText: string;
  updatedAt: string | null;
}

export function getProfile(): MasterProfile {
  const row = getDb().prepare("SELECT value, updated_at FROM settings WHERE key = 'profile'").get() as
    | { value: string; updated_at: string }
    | undefined;
  if (!row) return { cv: null, rawText: "", updatedAt: null };
  const data = safeJson(row.value) as { cv?: unknown; rawText?: string } | null;
  const cv = data?.cv ? cvSchema.safeParse(data.cv) : null;
  return {
    cv: cv?.success ? cv.data : null,
    rawText: data?.rawText ?? "",
    updatedAt: row.updated_at,
  };
}

export function setProfile(profile: { cv: Cv | null; rawText: string }) {
  const cv = profile.cv ? cvSchema.parse(profile.cv) : null;
  getDb()
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES ('profile', ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    )
    .run(JSON.stringify({ cv, rawText: profile.rawText }));
}

export function safeJson(text: string | null | undefined): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
