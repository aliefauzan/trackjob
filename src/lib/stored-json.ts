import { z } from "zod";
import { matchSchema, prepSchema, type Match, type PrepPack } from "./types";

/**
 * Ratings and interview packs are JSON text written by an AI, some of it by older versions. These
 * readers never throw and always return every field, so a page can draw what is there. Null = nothing usable.
 */

const text = z.string().catch("");
const list = z.array(z.unknown()).catch([]).transform((xs) => xs.filter((x): x is string => typeof x === "string" && x.trim() !== ""));
/** A list of objects: items that are not objects are left out. */
const rows = <T extends z.ZodType>(item: T) =>
  z.array(z.unknown()).catch([]).transform((xs) => xs.flatMap((x) => (x && typeof x === "object" ? [item.parse(x)] : [])));

const looseMatch = z.object({
  score: matchSchema.shape.score.catch(0),
  verdict: matchSchema.shape.verdict.catch("stretch"),
  summary: text,
  matchedSkills: list,
  missingSkills: list,
  redFlags: list,
  seniorityFit: matchSchema.shape.seniorityFit.catch("unknown"),
  language: matchSchema.shape.language.catch("en"),
});

const EMPTY = {};
const loosePrep = z.object({
  company: z.preprocess((v) => (v && typeof v === "object" ? v : EMPTY), z.object({
    overview: text, products: list, businessModel: text, cultureAndValues: list,
    recentNews: rows(z.object({ title: text, date: text, url: text, why: text })),
    techStack: list, competitors: list, sources: list,
  })),
  role: z.preprocess((v) => (v && typeof v === "object" ? v : EMPTY), z.object({
    whatTheyNeed: text, keyRequirements: list, yourStrengths: list, gapsAndHowToAddress: rows(z.object({ gap: text, approach: text })),
  })),
  pitch: text,
  likelyQuestions: rows(z.object({
    question: text, category: prepSchema.shape.likelyQuestions.element.shape.category.catch("role"), whyTheyAsk: text, suggestedAnswer: text,
  })),
  questionsToAsk: list,
  checklist: list,
  salaryNotes: text,
});

function parse(raw: string | null | undefined): unknown {
  try {
    return JSON.parse(raw ?? "null");
  } catch {
    return null;
  }
}

export function readMatch(raw: string | null | undefined): Match | null {
  const v = parse(raw);
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const m = looseMatch.parse(v);
  // Without a reason there is nothing to show next to the number.
  return m.summary || m.matchedSkills.length || m.missingSkills.length || m.redFlags.length ? m : null;
}

export function readPrepPack(raw: string | null | undefined): PrepPack | null {
  const v = parse(raw);
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const p = loosePrep.parse(v);
  const empty = !p.pitch && !p.likelyQuestions.length && !p.checklist.length && !p.questionsToAsk.length && !p.company.overview && !p.role.whatTheyNeed;
  return empty ? null : p;
}

/** Ticked checklist lines: each one once, and only lines the list still has. */
export function readChecklistDone(raw: string | null | undefined, length: number): number[] {
  const v = parse(raw);
  return Array.isArray(v) ? [...new Set(v)].filter((i): i is number => Number.isInteger(i) && i >= 0 && i < length) : [];
}
