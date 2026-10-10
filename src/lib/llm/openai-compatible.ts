import { z } from "zod";

export interface OpenAiCompatibleCall<T extends z.ZodType> {
  apiKey: string;
  baseUrl: string;
  model: string;
  system: string;
  prompt: string;
  schema: T;
  timeoutMs?: number;
}

export class OpenAiCompatibleError extends Error {}

type ChatCompletion = {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
      refusal?: string | null;
    };
  }>;
  error?: { message?: string };
};

/** Structured JSON call against OpenAI's Chat Completions shape. */
export async function runOpenAiCompatible<T extends z.ZodType>(
  call: OpenAiCompatibleCall<T>,
): Promise<z.infer<T>> {
  if (!call.apiKey) throw new OpenAiCompatibleError("API key belum diisi. Buka Settings → AI models.");

  const jsonSchema: Record<string, unknown> = z.toJSONSchema(call.schema, { io: "output", target: "draft-7" });
  delete jsonSchema.$schema;
  const instructions = `${call.system}\n\nReturn only valid JSON matching this JSON Schema:\n${JSON.stringify(jsonSchema)}`;
  const body = {
    model: call.model,
    messages: [
      { role: "system", content: instructions },
      { role: "user", content: call.prompt },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "trackjob_response", strict: false, schema: jsonSchema },
    },
  };

  let response = await postCompletion(call, body);
  if (!response.ok && [400, 404, 422].includes(response.status)) {
    // Some compatible providers implement Chat Completions but not Structured Outputs.
    response = await postCompletion(call, { model: body.model, messages: body.messages });
  }
  const text = await response.text();
  let envelope: ChatCompletion;
  try {
    envelope = JSON.parse(text) as ChatCompletion;
  } catch {
    throw new OpenAiCompatibleError(`API returned non-JSON data (HTTP ${response.status}): ${text.slice(0, 300)}`);
  }
  if (!response.ok) {
    throw new OpenAiCompatibleError(`API error ${response.status}: ${(envelope.error?.message ?? text).slice(0, 600)}`);
  }

  const message = envelope.choices?.[0]?.message;
  if (message?.refusal) throw new OpenAiCompatibleError(`Model refused the request: ${message.refusal.slice(0, 400)}`);
  const content = Array.isArray(message?.content)
    ? message.content.map((part) => part.text ?? "").join("")
    : (message?.content ?? "");
  const raw = extractJson(content);
  const parsed = call.schema.safeParse(raw);
  if (!parsed.success) {
    throw new OpenAiCompatibleError(`Model returned invalid structured data: ${parsed.error.message.slice(0, 800)}`);
  }
  return parsed.data;
}

async function postCompletion(
  call: OpenAiCompatibleCall<z.ZodType>,
  body: Record<string, unknown>,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutMs = call.timeoutMs ?? 120_000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const baseUrl = call.baseUrl.replace(/\/+$/, "");
    return await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${call.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") {
      throw new OpenAiCompatibleError(`API timed out after ${Math.round(timeoutMs / 1000)}s`);
    }
    throw new OpenAiCompatibleError(`API request failed: ${(error as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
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
