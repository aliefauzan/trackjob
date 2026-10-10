import { currentOwnerId } from "./auth";
import { getDb } from "./db";
import { decryptSecret, encryptSecret } from "./secret";
import { configSchemas, type ConfigKey, type ConfigOf } from "./config";
import { cvSchema, type Cv } from "./types";

export async function getConfig<K extends ConfigKey>(key: K): Promise<ConfigOf<K>> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<{ value: string }[]>`select value from settings where owner_id = ${ownerId} and key = ${key}`;
  const raw = row ? safeJson(row.value) : {};
  const parsed = configSchemas[key].safeParse(raw ?? {});
  return (parsed.success ? parsed.data : configSchemas[key].parse({})) as ConfigOf<K>;
}

export async function setConfig<K extends ConfigKey>(key: K, value: unknown): Promise<ConfigOf<K>> {
  const ownerId = await currentOwnerId();
  const parsed = configSchemas[key].parse(value) as ConfigOf<K>;
  await getDb()`
    insert into settings (owner_id, key, value, updated_at) values (${ownerId}, ${key}, ${JSON.stringify(parsed)}, now())
    on conflict (owner_id, key) do update set value = excluded.value, updated_at = excluded.updated_at
  `;
  return parsed;
}

const LLM_API_KEY_SETTING = "llm_api_key";

/** API key stays server-side. TRACKJOB_AI_API_KEY overrides the saved value. */
export async function getLlmApiKey(): Promise<string> {
  const fromEnv = process.env.TRACKJOB_AI_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<{ value: string }[]>`
    select value from settings where owner_id = ${ownerId} and key = ${LLM_API_KEY_SETTING}
  `;
  return row ? decryptSecret(row.value.trim()) : "";
}

export async function hasLlmApiKey(): Promise<boolean> {
  return (await getLlmApiKey()).length > 0;
}

export async function setLlmApiKey(apiKey: string): Promise<void> {
  await setSecretSetting(LLM_API_KEY_SETTING, apiKey);
}

async function setSecretSetting(key: string, secret: string): Promise<void> {
  const ownerId = await currentOwnerId();
  const plainText = secret.trim();
  if (!plainText) {
    await getDb()`delete from settings where owner_id = ${ownerId} and key = ${key}`;
    return;
  }
  const value = encryptSecret(plainText);
  await getDb()`
    insert into settings (owner_id, key, value, updated_at) values (${ownerId}, ${key}, ${value}, now())
    on conflict (owner_id, key) do update set value = excluded.value, updated_at = excluded.updated_at
  `;
}

export interface MasterProfile {
  cv: Cv | null;
  rawText: string;
  updatedAt: string | null;
}

export async function getProfile(): Promise<MasterProfile> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<{ value: string; updated_at: string }[]>`
    select value, updated_at from settings where owner_id = ${ownerId} and key = 'profile'
  `;
  if (!row) return { cv: null, rawText: "", updatedAt: null };
  const data = safeJson(row.value) as { cv?: unknown; rawText?: string } | null;
  const cv = data?.cv ? cvSchema.safeParse(data.cv) : null;
  return {
    cv: cv?.success ? cv.data : null,
    rawText: data?.rawText ?? "",
    updatedAt: row.updated_at,
  };
}

export async function setProfile(profile: { cv: Cv | null; rawText: string }): Promise<void> {
  const ownerId = await currentOwnerId();
  const cv = profile.cv ? cvSchema.parse(profile.cv) : null;
  const value = JSON.stringify({ cv, rawText: profile.rawText });
  await getDb()`
    insert into settings (owner_id, key, value, updated_at) values (${ownerId}, 'profile', ${value}, now())
    on conflict (owner_id, key) do update set value = excluded.value, updated_at = excluded.updated_at
  `;
}

export function safeJson(text: string | null | undefined): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
