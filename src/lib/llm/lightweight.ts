import { z } from "zod";
import { getConfig, getLlmApiKey } from "../settings";
import { runAssistant } from "./assistants";
import type { AssistantCall } from "./cli";
import { runOpenAiCompatible } from "./openai-compatible";

/** Routes cheap, high-volume work independently from the writing/research provider. */
export async function runLightweight<T extends z.ZodType>(call: AssistantCall<T>): Promise<z.infer<T>> {
  const llm = await getConfig("llm");
  if (llm.lightweightProvider === "assistant") return runAssistant("light", call);
  return runOpenAiCompatible({
    apiKey: await getLlmApiKey(),
    baseUrl: llm.lightweightApiBaseUrl,
    model: llm.lightweightApiModel,
    system: call.system,
    prompt: call.prompt,
    schema: call.schema,
    timeoutMs: call.timeoutMs,
  });
}
