import { z } from "zod";
import { AssistantError } from "./cli";
import { httpErrorKind, NO_KEY, runOpenAiCompatible } from "./openai-compatible";

export interface OpenAiCompatibleResponsesCall<T extends z.ZodType> {
  apiKey: string;
  baseUrl: string;
  model: string;
  system: string;
  prompt: string;
  schema: T;
  webSearch?: boolean;
  timeoutMs?: number;
}

export class OpenAiCompatibleResponsesError extends AssistantError {}

type ResponsesEnvelope = {
  output_text?: string;
  output?: Array<{
    type?: string;
    text?: string;
    content?: string | Array<{ type?: string; text?: string; refusal?: string }>;
  }>;
  choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
  error?: { message?: string };
  incomplete_details?: { reason?: string } | null;
};

/** Structured JSON call through an OpenAI-compatible Responses API. */
export async function runOpenAiCompatibleResponses<T extends z.ZodType>(
  call: OpenAiCompatibleResponsesCall<T>,
): Promise<z.infer<T>> {
  if (!call.apiKey) throw new OpenAiCompatibleResponsesError(NO_KEY, "login");

  const jsonSchema: Record<string, unknown> = z.toJSONSchema(call.schema, { io: "output", target: "draft-7" });
  delete jsonSchema.$schema;
  const instructions = `${call.system}\n\nReturn only valid JSON matching this JSON Schema:\n${JSON.stringify(jsonSchema)}`;
  const body: Record<string, unknown> = {
    model: call.model,
    instructions,
    input: call.prompt,
    store: false,
    text: {
      format: {
        type: "json_schema",
        name: "trackjob_response",
        strict: false,
        schema: jsonSchema,
      },
    },
  };
  if (call.webSearch) body.tools = [{ type: "web_search" }];

  const controller = new AbortController();
  const timeoutMs = call.timeoutMs ?? 300_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  let responseText: string;
  try {
    const baseUrl = call.baseUrl.replace(/\/+$/, "");
    response = await fetch(`${baseUrl}/responses`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${call.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    // Read inside the time limit: a provider can answer with headers and then never send the text.
    responseText = await response.text();
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      throw new OpenAiCompatibleResponsesError(`AI API timed out after ${Math.round(timeoutMs / 1000)}s`, "timeout");
    }
    throw new OpenAiCompatibleResponsesError(`AI API request failed: ${(error as Error).message}`);
  } finally {
    clearTimeout(timer);
  }

  let envelope: ResponsesEnvelope;
  try {
    envelope = JSON.parse(responseText) as ResponsesEnvelope;
  } catch {
    throw new OpenAiCompatibleResponsesError(`AI API returned non-JSON data (HTTP ${response.status}): ${responseText.slice(0, 300)}`, response.ok ? "answer" : httpErrorKind(response.status));
  }
  if (!response.ok) {
    throw new OpenAiCompatibleResponsesError(`AI API error ${response.status}: ${(envelope.error?.message ?? responseText).slice(0, 600)}`, httpErrorKind(response.status));
  }
  if (envelope.incomplete_details?.reason) {
    throw new OpenAiCompatibleResponsesError(`AI response incomplete: ${envelope.incomplete_details.reason}`, "answer");
  }

  const refusal = envelope.output
    ?.flatMap((item) => (Array.isArray(item.content) ? item.content : []))
    .find((part) => part.type === "refusal")?.refusal;
  if (refusal) throw new OpenAiCompatibleResponsesError(`AI model refused the request: ${refusal.slice(0, 400)}`, "answer");

  const content = collectResponseText(envelope);
  const parsed = call.schema.safeParse(extractJson(content));
  if (!parsed.success) {
    if (!call.webSearch) {
      try {
        return await runOpenAiCompatible({
          apiKey: call.apiKey,
          baseUrl: call.baseUrl,
          model: call.model,
          system: call.system,
          prompt: call.prompt,
          schema: call.schema,
          timeoutMs: call.timeoutMs,
        });
      } catch (fallbackError) {
        throw new OpenAiCompatibleResponsesError(
          `AI model returned invalid structured data through /responses and /chat/completions: ${(fallbackError as Error).message.slice(0, 700)}`,
          "answer",
        );
      }
    }
    const outputTypes = envelope.output?.map((item) => item.type ?? "unknown").join(", ") || "none";
    throw new OpenAiCompatibleResponsesError(
      `AI model returned invalid structured data (${content.length} text chars; output types: ${outputTypes}): ${parsed.error.message.slice(0, 600)}`,
      "answer",
    );
  }
  return parsed.data;
}

function collectResponseText(envelope: ResponsesEnvelope): string {
  if (typeof envelope.output_text === "string" && envelope.output_text.trim()) return envelope.output_text;
  const chunks: string[] = [];
  for (const item of envelope.output ?? []) {
    if (typeof item.text === "string") chunks.push(item.text);
    if (typeof item.content === "string") chunks.push(item.content);
    else if (Array.isArray(item.content)) {
      for (const part of item.content) if (typeof part.text === "string") chunks.push(part.text);
    }
  }
  for (const choice of envelope.choices ?? []) {
    const content = choice.message?.content;
    if (typeof content === "string") chunks.push(content);
    else if (Array.isArray(content)) {
      for (const part of content) if (typeof part.text === "string") chunks.push(part.text);
    }
  }
  return chunks.join("\n");
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}
