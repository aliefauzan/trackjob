import { answerFor, loadAnswerSources, rememberUnanswered } from "@/lib/apply/answers";
import { answersRequestSchema, guardExtension } from "@/lib/extension";

/**
 * Answers for the form fields the extension found on a page, using the same
 * matching as the LinkedIn assistant (Applicant details, Answer Bank, master CV). Questions with no answer are added to the
 * Answer Bank (empty) so you only ever answer each one once.
 */
export async function POST(req: Request) {
  const denied = await guardExtension(req);
  if (denied) return denied;

  const parsed = answersRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Expected { questions: string[] }." }, { status: 400 });

  const { applicant, bank, cv } = await loadAnswerSources();
  const answers: Record<string, string | null> = {};
  for (const question of parsed.data.questions) answers[question] = answerFor(question, applicant, bank, cv);

  const unanswered = Object.keys(answers).filter((question) => answers[question] === null);
  const added = await rememberUnanswered(unanswered, "extension,unanswered", bank);
  return Response.json({ answers, addedToBank: added });
}
