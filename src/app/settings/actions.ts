"use server";

import { revalidatePath } from "next/cache";
import { llmConfigSchema, mergeEdits, type ConfigKey, type ConfigOf } from "@/lib/config";
import { getConfig, hasLlmApiKey, setConfig, setLlmApiKey } from "@/lib/settings";
import { skipStaleJobs } from "@/lib/stale-jobs";
import { cronProblem } from "./cron-problem";

export type Saved<T> = { ok: true; value: T } | { ok: false; error: string };

/** Saves what changed since `base`, the settings this form was loaded with, on top of what is stored now. */
export async function saveSection<K extends ConfigKey>(key: K, base: ConfigOf<K>, value: ConfigOf<K>): Promise<Saved<ConfigOf<K>>> {
  try {
    const next = mergeEdits(base, value, await getConfig(key));
    if (key === "automation") {
      const { enabled, cron } = next as ConfigOf<"automation">;
      const problem = enabled ? cronProblem(cron) : null;
      if (problem) return { ok: false, error: problem };
    }
    const saved = await setConfig(key, next);
    revalidatePath("/", "layout");
    return { ok: true, value: saved };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

/** The AI settings and their API key. The key goes first: settings that need a key must not be stored without it. */
export async function saveAi(base: ConfigOf<"llm">, value: ConfigOf<"llm">, apiKey: string, removeKey: boolean): Promise<Saved<ConfigOf<"llm">> & { keySaved?: boolean }> {
  try {
    const usesApi = [value.lightweightProvider, value.writingProvider].includes("openai_compatible");
    if (usesApi && !apiKey.trim() && (removeKey || !(await hasLlmApiKey()))) {
      return { ok: false, error: "API key wajib diisi kalau lo pakai API. Isi key-nya, atau ganti ke Asisten." };
    }
    llmConfigSchema.parse(value);
    if (apiKey.trim()) await setLlmApiKey(apiKey);
    const res = await saveSection("llm", base, value);
    if (res.ok && removeKey && !apiKey.trim()) await setLlmApiKey("");
    return { ...res, keySaved: await hasLlmApiKey() };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function skipStale() {
  try {
    const skipped = await skipStaleJobs();
    revalidatePath("/", "layout");
    return { ok: true as const, skipped };
  } catch {
    return { ok: false as const, error: "Gagal ngelewatin loker lama. Nggak ada yang berubah." };
  }
}
