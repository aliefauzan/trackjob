import type { z } from "zod";
import type { LlmConfig } from "../config";
import { getConfig } from "../settings";
import { ASSISTANTS } from "./assistant-info";
import { runClaude } from "./claude";
import { AssistantError, type AssistantCall } from "./cli";
import { runCodex } from "./codex";

export { ASSISTANTS } from "./assistant-info";

/** "light": many cheap calls (scoring, short messages). "writing": CVs, letters, research. */
export type Work = "light" | "writing";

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
    default:
      throw new AssistantError(`${ASSISTANTS[llm.assistant].label} is not supported yet`);
  }
}
