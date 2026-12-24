import { covers } from "./answer-topics";
import type { ApplicantConfig } from "./config";
import * as repo from "./repo";
import { getConfig } from "./settings";

/**
 * Screening answers that follow straight from Data diri, so the
 * Answer Bank isn't empty on day one. Only questions you haven't answered yet.
 */
export async function answerSeeds(): Promise<{ question: string; answer: string }[]> {
  const [a, answers] = await Promise.all([getConfig("applicant"), repo.listAnswers()]);
  const answered = answers.filter((r) => r.answer.trim());
  return proposals(a)
    .filter(([q, ans]) => ans.trim() && !answered.some((r) => covers(r.question, q)))
    .map(([question, answer]) => ({ question, answer: answer.trim() }));
}

const YEARS = "How many years of work experience do you have?";
const RELOCATE = "Are you willing to relocate?";
/** Only the exact question follows: "2" can also be the years with one skill, and "No" the answer about moving abroad. */
const EXACT = new Set([YEARS, RELOCATE]);

const proposals = (a: ApplicantConfig): [string, string][] => [
  [RELOCATE, a.city || a.preferredLocations.length ? (a.willingToRelocate ? "Yes" : "No") : ""],
  ["Where are you currently based?", a.city],
  ["What is your expected salary?", a.expectedSalary],
  ["What is your notice period?", a.noticePeriod],
  ["When can you start?", a.availableFrom],
  [YEARS, a.yearsOfExperience],
  ["What is your English proficiency level?", a.englishLevel],
];

/**
 * After a change in Data diri: answers that were copied from it follow along, or a form still gets the old salary.
 * The question can have other words ("expected monthly salary (IDR)"). An answer in other words is the user's own and stays.
 */
export async function followApplicant(before: ApplicantConfig, after: ApplicantConfig): Promise<void> {
  const now = new Map(proposals(after));
  const changed = proposals(before).filter(([q, ans]) => ans.trim() && now.get(q)!.trim() && now.get(q)!.trim() !== ans.trim());
  if (!changed.length) return;
  for (const row of await repo.listAnswers()) {
    const hit = changed.find(([q, ans]) => (row.question === q || (!EXACT.has(q) && covers(row.question, q))) && row.answer.trim() === ans.trim());
    if (hit) await repo.upsertAnswer({ id: row.id, question: row.question, answer: now.get(hit[0])!.trim(), tags: row.tags ?? undefined });
  }
}

/** Save the seeds; fills an unanswered row with the same question instead of duplicating it. */
export async function saveAnswerSeeds(): Promise<number> {
  const [seeds, answers] = await Promise.all([answerSeeds(), repo.listAnswers()]);
  const existing = new Map(answers.map((r) => [r.question.trim().toLowerCase(), r]));
  for (const s of seeds) {
    const row = existing.get(s.question.toLowerCase());
    await repo.upsertAnswer({ id: row?.id, question: s.question, answer: s.answer, tags: row?.tags ?? "profile" });
  }
  return seeds.length;
}
