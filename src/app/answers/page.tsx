import Link from "next/link";
import { fillAnswersFromProfile } from "@/app/actions";
import { ActionButton } from "@/components/client";
import { MenuBack } from "@/components/menu-back";
import { ProfileTabs } from "@/components/profile-tabs";
import { num, PageHead, SectionHead } from "@/components/ui";
import { answerSeeds } from "@/lib/answer-seeds";
import { groupAnswers, openQuestions, questionName } from "@/lib/answer-topics";
import { STARTER_QUESTIONS } from "@/lib/onboarding";
import * as repo from "@/lib/repo";
import { AddAnswer, AnswerButton } from "./answer-dialog";

export const metadata = { title: "Jawaban form" };

export default async function AnswersPage() {
  const [answers, seeds] = await Promise.all([repo.listAnswers(), answerSeeds()]);
  const answered = answers.filter((a) => a.answer.trim());
  // Questions a form asked and nobody has answered, then the common ones that are not in the bank at all.
  const asked = answers.filter((a) => !a.answer.trim());
  const common = openQuestions(STARTER_QUESTIONS, [...answers, ...seeds].map((a) => a.question));
  const open: { id?: number; question: string; tags: string | null }[] = [...asked, ...common];

  return (
    <>
      <MenuBack />
      <PageHead
        title={answered.length ? `${num(answered.length)} jawaban siap pakai` : "Belum ada jawaban form"}
        sub="Dipakai otomatis tiap ngisi form lamaran"
        actions={<AddAnswer />}
      />
      <ProfileTabs active="answers" answers={answered.length} />
      <div className="space-y-6">
        {open.length > 0 && (
          <section className="card px-5 pt-5 pb-2">
            <SectionHead title="Sering ditanya, belum lo jawab" />
            <ul className="mt-3">
              {open.map((q) => (
                <li key={q.id ?? q.question} className="flex min-h-[54px] items-center gap-4 border-t border-border py-2">
                  <span className="min-w-0 flex-1 text-[15px] leading-[21px] font-medium [overflow-wrap:anywhere]">{questionName(q.question)}</span>
                  <AnswerButton row={{ id: q.id, question: q.question, answer: "", tags: q.tags ?? "" }} className="btn">Jawab</AnswerButton>
                </li>
              ))}
            </ul>
          </section>
        )}

        {seeds.length > 0 && (
          <section className="card card-pad">
            <SectionHead
              title={`${num(seeds.length)} jawaban bisa diambil dari Data diri`}
              action={<ActionButton action={fillAnswersFromProfile} className="btn btn-primary">Simpan semua</ActionButton>}
            />
            <dl className="mt-3 space-y-2.5">
              {seeds.map((s) => (
                <div key={s.question} className="text-[14px] leading-5 sm:flex sm:gap-4">
                  <dt className="text-[#45413f] sm:w-1/2">{questionName(s.question)}</dt>
                  <dd className="font-medium sm:flex-1">{s.answer}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[13px] leading-[18px] text-muted-foreground">Mau ganti isinya? <Link href="/profile/data" className="link">Ubah Data diri</Link></p>
          </section>
        )}

        {groupAnswers(answered).map((g) => (
          <section key={g.topic} className="card px-5 pt-5 pb-1.5">
            <SectionHead title={g.label} />
            <ul className="mt-3">
              {g.rows.map((a) => (
                <li key={a.id} className="flex min-h-[49px] items-center gap-4 border-t border-border py-2 text-[14px] leading-5">
                  <div className="min-w-0 flex-1 sm:flex sm:gap-4">
                    <p className="min-w-0 text-[#45413f] [overflow-wrap:anywhere] sm:w-[53%]">{questionName(a.question)}</p>
                    <p className="min-w-0 font-medium whitespace-pre-line [overflow-wrap:anywhere] sm:flex-1">{a.answer}</p>
                  </div>
                  <AnswerButton row={{ id: a.id, question: a.question, answer: a.answer, tags: a.tags ?? "" }} className="-mr-2 shrink-0 rounded px-2 py-1.5 font-medium text-muted-foreground hover:text-foreground max-md:min-h-10">Ubah</AnswerButton>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
