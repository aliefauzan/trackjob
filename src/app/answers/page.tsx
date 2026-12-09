import { Trash2 } from "lucide-react";
import Link from "next/link";
import { fillAnswersFromProfile, removeAnswer, saveAnswer } from "@/app/actions";
import { answerSeeds } from "@/lib/answer-seeds";
import { ActionButton } from "@/components/client";
import { Card, PageHeader } from "@/components/ui";
import * as repo from "@/lib/repo";
import { plural } from "@/lib/plural";

export const metadata = { title: "Answer bank" };

const STARTERS = [
  "Are you legally authorized to work in Indonesia?",
  "Will you now or in the future require sponsorship?",
  "Are you willing to relocate?",
  "Are you comfortable working onsite / hybrid?",
  "How many years of experience do you have with React?",
  "What is your expected salary?",
  "What is your notice period?",
  "What is your English proficiency level?",
];

export default async function AnswersPage() {
  const [answers, seeds] = await Promise.all([repo.listAnswers(), answerSeeds()]);
  const unanswered = answers.filter((a) => !a.answer.trim());
  const answered = answers.filter((a) => a.answer.trim());
  const existing = new Set(answers.map((a) => a.question.toLowerCase()));
  const seeded = new Set(seeds.map((s) => s.question.toLowerCase()));
  const starters = STARTERS.filter((s) => !existing.has(s.toLowerCase()) && !seeded.has(s.toLowerCase()));

  return (
    <>
      <PageHeader
        title="Answer Bank"
        subtitle="Reusable answers for screening questions. The apply assistant matches form questions to these, and saves any new question it can't answer here for you."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {unanswered.length > 0 && (
            <Card title={`Needs your answer (${unanswered.length})`}>
              <div className="space-y-3">
                {unanswered.map((a) => (
                  <AnswerForm key={a.id} id={a.id} question={a.question} answer="" tags={a.tags ?? ""} highlight />
                ))}
              </div>
            </Card>
          )}
          <Card title={`Saved answers (${answered.length})`}>
            <div className="space-y-3">
              {answered.length === 0 && <p className="muted">None yet.</p>}
              {answered.map((a) => (
                <AnswerForm key={a.id} id={a.id} question={a.question} answer={a.answer} tags={a.tags ?? ""} />
              ))}
            </div>
          </Card>
        </div>
        <div className="space-y-6">
          {seeds.length > 0 && (
            <Card title={`From your profile (${seeds.length})`}>
              <p className="mb-3 text-xs text-zinc-500">
                Taken from <Link href="/profile#applicant" className="underline">Applicant details</Link>. One click saves them all.
              </p>
              <ul className="mb-3 space-y-1.5 text-sm">
                {seeds.map((s) => (
                  <li key={s.question}>
                    <span className="text-zinc-500">{s.question}</span> <span className="font-medium">{s.answer}</span>
                  </li>
                ))}
              </ul>
              <ActionButton action={fillAnswersFromProfile} className="btn btn-primary btn-sm">
                Save {plural(seeds.length, "answer")}
              </ActionButton>
            </Card>
          )}
          <Card title="Add an answer">
            <AnswerForm question="" answer="" tags="" />
          </Card>
          {starters.length > 0 && (
            <Card title="Common questions">
              <p className="mb-3 text-xs text-zinc-500">Answer these once and most Easy Apply forms fill themselves.</p>
              <div className="space-y-3">
                {starters.map((q) => (
                  <AnswerForm key={q} question={q} answer="" tags="" compact />
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}

function AnswerForm({ id, question, answer, tags, highlight, compact }: { id?: number; question: string; answer: string; tags: string; highlight?: boolean; compact?: boolean }) {
  return (
    <form action={saveAnswer} className={`rounded-lg border p-3 ${highlight ? "border-amber-200 bg-amber-50/50" : "border-zinc-200"}`}>
      {id && <input type="hidden" name="id" value={id} />}
      {compact ? (
        <>
          <input type="hidden" name="question" value={question} />
          <div className="mb-1.5 text-sm font-medium">{question}</div>
        </>
      ) : (
        <input name="question" aria-label="Question" defaultValue={question} placeholder="Question" className="input mb-2 font-medium" required />
      )}
      <textarea name="answer" aria-label={question ? `Answer: ${question}` : "Answer"} defaultValue={answer} rows={compact ? 2 : 3} placeholder="Your answer (for Yes/No questions write exactly Yes or No)" className="input" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {!compact && <input name="tags" aria-label="Tags" defaultValue={tags} placeholder="tags" className="input w-40 min-w-0 flex-1 text-xs sm:flex-none" />}
        <div className="flex-1" />
        {id && (
          <ActionButton action={removeAnswer.bind(null, id)} className="btn btn-ghost btn-sm" label="Delete answer">
            <Trash2 className="size-3" />
          </ActionButton>
        )}
        <button className="btn btn-sm">Save</button>
      </div>
    </form>
  );
}
