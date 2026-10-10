import * as repo from "./repo";
import { getConfig } from "./settings";

/**
 * Screening answers that follow straight from Profile → Applicant details, so the
 * Answer Bank isn't empty on day one. Only questions you haven't answered yet.
 */
export async function answerSeeds(): Promise<{ question: string; answer: string }[]> {
  const [a, answers] = await Promise.all([getConfig("applicant"), repo.listAnswers()]);
  const proposals: [string, string][] = [
    ["Are you willing to relocate?", a.city || a.preferredLocations.length ? (a.willingToRelocate ? "Yes" : "No") : ""],
    ["Where are you currently based?", a.city],
    ["What is your expected salary?", a.expectedSalary],
    ["What is your notice period?", a.noticePeriod],
    ["When can you start?", a.availableFrom],
    ["How many years of work experience do you have?", a.yearsOfExperience],
    ["What is your English proficiency level?", a.englishLevel],
  ];
  const answered = new Set(
    answers
      .filter((r) => r.answer.trim())
      .map((r) => r.question.trim().toLowerCase()),
  );
  return proposals
    .filter(([q, ans]) => ans.trim() && !answered.has(q.toLowerCase()))
    .map(([question, answer]) => ({ question, answer: answer.trim() }));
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
