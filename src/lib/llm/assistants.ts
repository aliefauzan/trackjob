import type { z } from "zod";
import type { LlmConfig } from "../config";
import { getConfig } from "../settings";
import { runAntigravity } from "./antigravity";
import { runClaude } from "./claude";
import { AssistantError, type AssistantCall } from "./cli";
import { runCodex } from "./codex";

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
  return callAssistant(await getConfig("llm"), work, call);
}

async function callAssistant<T extends z.ZodType>(llm: LlmConfig, work: Work, call: AssistantCall<T>): Promise<z.infer<T>> {
  const model = modelFor(llm, work);
  switch (llm.assistant) {
    case "claude":
      return runClaude(call, { bin: llm.cliPath, model, ignoreUserSettings: llm.ignoreUserSettings });
    case "codex":
      return runCodex(call, { bin: llm.codexCliPath, model });
    case "antigravity":
      if (!antigravityAllowed()) throw new AssistantError(ANTIGRAVITY_OFF);
      return runAntigravity(call, { bin: llm.antigravityCliPath, model });
  }
}
