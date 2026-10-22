import { z } from "zod";
import type { ContactRow } from "./types";

/**
 * Networking with people at a job's company: HR and the leaders above the role.
 * TrackJob never touches LinkedIn here. You find the person, paste their profile,
 * and send every message yourself; TrackJob drafts the small talk.
 */

export const RELATIONS = {
  hr: "HR / recruiter / talent acquisition",
  leader: "hiring manager or leader above the role (team lead, head, director, C-level, founder)",
  peer: "someone working in the team or a similar role",
} as const;
export type Relation = keyof typeof RELATIONS;

export const OUTREACH_STEPS = {
  connect: "connection request note",
  opener: "first message after they accepted",
  reply: "reply to their latest message",
  follow_up: "gentle follow-up after no reply",
} as const;
export type OutreachStep = keyof typeof OUTREACH_STEPS;

/** LinkedIn caps personalised invitation notes at 200 characters on free accounts. */
export const CONNECT_NOTE_MAX = 200;

export const threadMessageSchema = z.object({
  from: z.enum(["me", "them"]),
  text: z.string(),
  at: z.string(),
});
export type ThreadMessage = z.infer<typeof threadMessageSchema>;

export const outreachDraftSchema = z.object({
  options: z
    .array(
      z.object({
        text: z.string().describe("The message, ready to paste"),
        angle: z.string().describe("The small-talk hook it uses, in a few words"),
      }),
    )
    .min(1)
    .max(3),
  tip: z.string().describe("One line on what to aim for next in this conversation"),
});
export type OutreachDraft = z.infer<typeof outreachDraftSchema>;

export type StoredSuggestions = OutreachDraft & { step: OutreachStep; at: string };

export function asRelation(value: unknown): Relation {
  return typeof value === "string" && Object.hasOwn(RELATIONS, value) ? (value as Relation) : "hr";
}

export function asStep(value: unknown): OutreachStep | null {
  return typeof value === "string" && Object.hasOwn(OUTREACH_STEPS, value) ? (value as OutreachStep) : null;
}

const storedSuggestionsSchema = outreachDraftSchema.extend({
  step: z.enum(Object.keys(OUTREACH_STEPS) as [OutreachStep, ...OutreachStep[]]),
  at: z.string(),
});

function parseJson(text: string | null): unknown {
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

export function readThread(contact: Pick<ContactRow, "thread_json">): ThreadMessage[] {
  const parsed = z.array(threadMessageSchema).safeParse(parseJson(contact.thread_json));
  return parsed.success ? parsed.data : [];
}

export function readSuggestions(contact: Pick<ContactRow, "suggestions_json">): StoredSuggestions | null {
  const parsed = storedSuggestionsSchema.safeParse(parseJson(contact.suggestions_json));
  return parsed.success ? parsed.data : null;
}

/** What to write next, judged from the conversation so far. */
export function nextStep(thread: ThreadMessage[]): OutreachStep {
  const last = thread.at(-1);
  if (!last) return "connect";
  if (last.from === "them") return "reply";
  const theyReplied = thread.some((m) => m.from === "them");
  const mine = thread.filter((m) => m.from === "me").length;
  return !theyReplied && mine === 1 ? "opener" : "follow_up";
}

/** LinkedIn people searches for the company's HR and leadership. Opened by you, never fetched by TrackJob. */
export function peopleSearchLinks(company: string): { label: string; url: string }[] {
  const searches: [string, string][] = [
    ["HR & recruiters", "HR recruiter talent acquisition"],
    ["Hiring managers", "engineering manager head lead"],
    ["Leadership", "CTO VP director founder"],
  ];
  return searches.map(([label, keywords]) => ({
    label,
    url: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(`${company} ${keywords}`)}`,
  }));
}

export function appendMessage(thread: ThreadMessage[], from: ThreadMessage["from"], text: string, at = new Date().toISOString()): ThreadMessage[] {
  const clean = text.trim();
  return clean ? [...thread, { from, text: clean, at }] : thread;
}

/** Only http(s) links are rendered as hrefs, so a pasted `javascript:` URL can't run. */
export function cleanProfileUrl(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  try {
    const url = new URL(/^[a-z]+:/i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}
