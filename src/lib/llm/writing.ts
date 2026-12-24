import { z } from "zod";
import { getConfig, getLlmApiKey } from "../settings";
import { runAssistant } from "./assistants";
import type { AssistantCall } from "./cli";
import { withLocalContext } from "./local-context";
import { runOpenAiCompatibleResponses } from "./openai";

/** Routes CV parsing/writing and research through the provider selected in Settings. */
export async function runWriting<T extends z.ZodType>(call: AssistantCall<T>): Promise<z.infer<T>> {
  const llm = await getConfig("llm");
  if (llm.writingProvider === "assistant") return runAssistant("writing", call);

  const usesWebSearch = (call.tools ?? []).some((tool) => tool === "WebSearch" || tool === "WebFetch");

  return runOpenAiCompatibleResponses({
    apiKey: await getLlmApiKey(),
    baseUrl: llm.writingApiBaseUrl,
    model: llm.writingApiModel,
    system: call.system,
    prompt: withLocalContext(call.prompt, call.addDirs),
    schema: call.schema,
    webSearch: usesWebSearch,
    timeoutMs: call.timeoutMs,
  });
}
