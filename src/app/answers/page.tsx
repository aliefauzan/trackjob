import { Trash2 } from "lucide-react";
import { removeAnswer, saveAnswer } from "@/app/actions";
import { ActionButton } from "@/components/client";
import { Card, PageHeader } from "@/components/ui";
import * as repo from "@/lib/repo";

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

export default function AnswersPage() {
  const answers = repo.listAnswers();
  const unanswered = answers.filter((a) => !a.answer.trim());
  const answered = answers.filter((a) => a.answer.trim());
  const existing = new Set(answers.map((a) => a.question.toLowerCase()));
  const starters = STARTERS.filter((s) => !existing.has(s.toLowerCase()));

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
        <input name="question" defaultValue={question} placeholder="Question" className="input mb-2 font-medium" required />
      )}
      <textarea name="answer" defaultValue={answer} rows={compact ? 1 : 2} placeholder="Your answer (for Yes/No questions write exactly Yes or No)" className="input" />
      <div className="mt-2 flex items-center gap-2">
        {!compact && <input name="tags" defaultValue={tags} placeholder="tags" className="input w-40 text-xs" />}
        <div className="flex-1" />
        {id && (
          <ActionButton action={removeAnswer.bind(null, id)} className="btn btn-ghost btn-sm">
            <Trash2 className="size-3" />
          </ActionButton>
        )}
        <button className="btn btn-sm">Save</button>
      </div>
    </form>
  );
}
