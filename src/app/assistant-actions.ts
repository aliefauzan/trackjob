"use server";

import { currentOwnerId } from "@/lib/auth";
import { ASSISTANT_IDS, type AssistantId } from "@/lib/config";
import { antigravityAllowed, checkAssistant, lastAssistantStatus, type AssistantStatus } from "@/lib/llm/assistants";

/** The result of the last call or check of each assistant. Does not call any AI. */
export async function assistantStatuses() {
  await currentOwnerId();
  const entries = await Promise.all(ASSISTANT_IDS.map(async (id) => [id, await lastAssistantStatus(id)] as const));
  return { statuses: Object.fromEntries(entries) as Record<AssistantId, AssistantStatus | null>, antigravityAllowed: antigravityAllowed() };
}

/** Asks the assistant for a real answer. Uses a little of the user's quota. */
export async function testAssistant(id: AssistantId): Promise<AssistantStatus> {
  await currentOwnerId();
  if (!ASSISTANT_IDS.includes(id)) throw new Error("Unknown assistant.");
  return checkAssistant(id);
}
