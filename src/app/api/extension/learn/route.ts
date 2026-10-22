import { learnAnswers } from "@/lib/apply/answers";
import { guardExtension, learnRequestSchema } from "@/lib/extension";

/**
 * Answers you typed yourself into fields TrackJob couldn't fill. Standard fields
 * go to Profile → Applicant details, the rest to the Answer Bank, so the next
 * form fills them for you.
 */
export async function POST(req: Request) {
  const denied = await guardExtension(req);
  if (denied) return denied;

  const parsed = learnRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Expected { items: { question, answer }[] }." }, { status: 400 });

  return Response.json(await learnAnswers(parsed.data.items, parsed.data.company));
}
