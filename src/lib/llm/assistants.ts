import { z } from "zod";
import { currentOwnerId } from "../auth";
import type { AssistantId, LlmConfig } from "../config";
import { getDb } from "../db";
import { getConfig, safeJson } from "../settings";
import { runAntigravity } from "./antigravity";
import { ASSISTANTS } from "./assistant-info";
import { runClaude, sanitizedEnv } from "./claude";
import { AssistantError, runCli, withWorkDir, type AssistantCall, type AssistantErrorKind } from "./cli";
import { runCodex } from "./codex";
import { firstCallAlone } from "./first-call";

export { ASSISTANTS } from "./assistant-info";

/** "light": many cheap calls (scoring, short messages). "writing": CVs, letters, research. */
export type Work = "light" | "writing";

/**
 * `agy -p` may read files outside its work folder, and a job ad can tell it to. Until a test shows
 * that this can be blocked, TrackJob does not call it by itself. TRACKJOB_ALLOW_ANTIGRAVITY=1 is for that test.
 */
const ANTIGRAVITY_OFF =
  "Antigravity error: not enabled for background work until its file access can be limited. Use an API key in Settings, or pick Claude Code or Codex.";
export const antigravityAllowed = () => process.env.TRACKJOB_ALLOW_ANTIGRAVITY === "1";

/** Model name for the chosen assistant. Empty = let its CLI choose. */
export function modelFor(llm: LlmConfig, work: Work): string {
  if (llm.assistant === "claude") return work === "light" ? llm.scoringModel : llm.writingModel;
  return llm.assistantModels[llm.assistant][work];
}

/** Runs one call through the assistant that is selected in Settings right now. */
export async function runAssistant<T extends z.ZodType>(work: Work, call: AssistantCall<T>): Promise<z.infer<T>> {
  const llm = await getConfig("llm");
  try {
    const answer = await firstCallAlone(llm.assistant, () => callAssistant(llm, work, call));
    await noteStatus(llm.assistant, { state: "connected", detail: "" });
    return answer;
  } catch (e) {
    const status = failedStatus(e);
    // A slow or overloaded AI says nothing about the connection.
    if (status.state !== "error") await noteStatus(llm.assistant, status);
    throw e;
  }
}

/** The assistant that does this work now, or null when Settings sends the work to an API. */
export async function activeAssistant(work: Work): Promise<AssistantId | null> {
  const llm = await getConfig("llm");
  return (work === "light" ? llm.lightweightProvider : llm.writingProvider) === "assistant" ? llm.assistant : null;
}

async function callAssistant<T extends z.ZodType>(llm: LlmConfig, work: Work, call: AssistantCall<T>): Promise<z.infer<T>> {
  const model = modelFor(llm, work);
  switch (llm.assistant) {
    case "claude":
      return runClaude(call, { bin: llm.cliPath, model, ignoreUserSettings: llm.ignoreUserSettings });
    case "codex":
      return runCodex(call, { bin: llm.codexCliPath, model });
    case "antigravity":
      if (!antigravityAllowed()) throw new AssistantError(ANTIGRAVITY_OFF, "disabled");
      return runAntigravity(call, { bin: llm.antigravityCliPath, model });
  }
}

// --- Connection state ----------------------------------------------------------

export type AssistantState = "connected" | "login" | "missing" | "error";
/** `kind` says why it is not connected. */
export type AssistantStatus = { state: AssistantState; kind?: AssistantErrorKind; detail: string; at: string };

/** One row for the web app, the worker and the terminal: they are separate processes. */
const STATUS_SETTING = "assistant_status";
const STATUS_FRESH_MS = 10 * 60_000;

/** Asks the assistant for a real answer and stores the result. Uses a little quota: never call it while rendering a page. */
export async function checkAssistant(id: AssistantId): Promise<AssistantStatus> {
  const status = await probeAssistant(id, await getConfig("llm"));
  // The result is worth showing even when it cannot be stored.
  await saveStatus(id, status).catch((e: Error) => console.error(`Could not save the assistant status: ${e.message}`));
  return status;
}

/** `checkAssistant` without the database, for `pnpm check` on a machine that is half set up. */
export async function probeAssistant(id: AssistantId, llm: LlmConfig): Promise<AssistantStatus> {
  const at = () => new Date().toISOString();
  const { short, loginCommand, installHint } = ASSISTANTS[id];
  const cli = {
    claude: { bin: llm.cliPath, args: ["auth", "status"], env: sanitizedEnv() },
    codex: { bin: llm.codexCliPath, args: ["login", "status"], env: process.env },
    antigravity: { bin: llm.antigravityCliPath, args: ["--version"], env: process.env },
  }[id];
  try {
    return await firstCallAlone(id, async () => {
      const res = await withWorkDir((cwd) => runCli({ label: short, ...cli, cwd, timeoutMs: 20_000, installHint }));
      // "Logged out" can be trusted. "Logged in" cannot: Codex says it even after its token was revoked.
      if (id !== "antigravity" && (res.code !== 0 || /not logged in|logged out|"loggedIn":\s*false/i.test(res.stdout + res.stderr))) {
        throw new AssistantError(`${short} is not logged in. Run \`${loginCommand}\`.`, "login");
      }
      await callAssistant({ ...llm, assistant: id }, "light", {
        schema: z.object({ ok: z.boolean() }),
        system: "You test an AI connection.",
        prompt: "Return ok: true.",
        timeoutMs: 60_000,
      });
      return { state: "connected", detail: "", at: at() };
    });
  } catch (e) {
    return { ...failedStatus(e), at: at() };
  }
}

/** The result of the last call or check. Reads one row; safe for pages. */
export async function lastAssistantStatus(id: AssistantId): Promise<AssistantStatus | null> {
  const ownerId = await currentOwnerId();
  const [row] = await getDb()<{ value: string }[]>`select value from settings where owner_id = ${ownerId} and key = ${STATUS_SETTING}`;
  return (safeJson(row?.value) as Partial<Record<AssistantId, AssistantStatus>> | null)?.[id] ?? null;
}

function failedStatus(e: unknown): Omit<AssistantStatus, "at"> {
  const kind = e instanceof AssistantError ? e.kind : "other";
  return { state: kind === "login" || kind === "missing" ? kind : "error", kind, detail: e instanceof Error ? e.message : String(e) };
}

/** Stores what a normal call found. Skips the write when nothing changed, and never fails the call itself. */
async function noteStatus(id: AssistantId, status: Omit<AssistantStatus, "at">): Promise<void> {
  try {
    const last = await lastAssistantStatus(id);
    if (last?.state === status.state && Date.now() - Date.parse(last.at) < STATUS_FRESH_MS) return;
    await saveStatus(id, { ...status, at: new Date().toISOString() });
  } catch {}
}

async function saveStatus(id: AssistantId, status: AssistantStatus): Promise<void> {
  const ownerId = await currentOwnerId();
  // Merged in the database, so two processes that check different assistants do not overwrite each other.
  await getDb()`
    insert into settings (owner_id, key, updated_at, value) values (${ownerId}, ${STATUS_SETTING}, now(), ${JSON.stringify({ [id]: status })})
    on conflict (owner_id, key) do update set value = (settings.value::jsonb || excluded.value::jsonb)::text, updated_at = excluded.updated_at
  `;
}
