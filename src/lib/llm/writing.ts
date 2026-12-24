import { z } from "zod";
import { getConfig, getLlmApiKey } from "../settings";
import { runAssistant } from "./assistants";
import type { AssistantCall } from "./cli";
import { collectLocalContext } from "./local-context";
import { runOpenAiCompatibleResponses } from "./openai";

/** Routes CV parsing/writing and research through the provider selected in Settings. */
export async function runWriting<T extends z.ZodType>(call: AssistantCall<T>): Promise<z.infer<T>> {
  const llm = await getConfig("llm");
  if (llm.writingProvider === "assistant") return runAssistant("writing", call);

  const localContext = collectLocalContext(call.addDirs ?? []);
  const prompt = localContext
    ? `${call.prompt}\n\n<local_evidence_files>\n${localContext}\n</local_evidence_files>`
    : call.prompt;
  const usesWebSearch = (call.tools ?? []).some((tool) => tool === "WebSearch" || tool === "WebFetch");

  return runOpenAiCompatibleResponses({
    apiKey: await getLlmApiKey(),
    baseUrl: llm.writingApiBaseUrl,
    model: llm.writingApiModel,
    system: call.system,
    prompt,
    schema: call.schema,
    webSearch: usesWebSearch,
    timeoutMs: call.timeoutMs,
  });
}
