import { BookOpen } from "lucide-react";
import Link from "next/link";
import { TaskButton } from "@/components/client";
import { MenuBack } from "@/components/menu-back";
import { Bar, CompanyLogo, EmptyState, num, PageHead, StageBadge } from "@/components/ui";
import { byInterview, prepStatus, type PrepStatus } from "@/lib/prep-status";
import * as repo from "@/lib/repo";
import { readChecklistDone, readPrepPack } from "@/lib/stored-json";
import { INTERVIEW_STAGES, type JobRow, type PrepRow } from "@/lib/types";

export const metadata = { title: "Persiapan interview" };

const TONE: Record<PrepStatus["tone"], string> = { late: "text-destructive", soon: "text-warning", plain: "" };

export default async function PrepIndex() {
  const now = new Date();
  const jobs = byInterview(await repo.listJobs({ stages: [...INTERVIEW_STAGES, "offer"], sort: "recent" }), now);
  const items = await Promise.all(
    jobs.map(async (job) => {
      const [prep, tasks] = await Promise.all([repo.latestPrep(job.id), repo.activeTasksForJob(job.id)]);
      return { job, prep, busy: tasks.some((t) => t.type === "prep") };
    }),
  );
  const todo = items.filter((i) => !i.prep).length;

  return (
    <>
      <MenuBack />
      <PageHead
        title={!jobs.length ? "Persiapan interview" : todo ? `${num(todo)} lamaran belum ada bahannya` : `Bahan buat ${num(jobs.length)} lamaran udah siap`}
        sub="AI bantu riset perusahaan, tebak pertanyaan, dan siapin jawaban"
      />
      {jobs.length === 0 ? (
        <EmptyState icon={<BookOpen />} title="Belum ada yang perlu disiapin" action={<Link href="/lamaran" className="btn btn-primary">Buka lamaran</Link>}>
          Begitu ada lamaran yang masuk screening, tes, atau interview, dia muncul di sini.
        </EmptyState>
      ) : (
        <ul className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
          {items.map((i) => <PrepCard key={i.job.id} {...i} status={prepStatus(i.job, now)} />)}
        </ul>
      )}
    </>
  );
}

function PrepCard({ job, prep, busy, status }: { job: JobRow; prep?: PrepRow; busy: boolean; status: PrepStatus }) {
  const total = readPrepPack(prep?.content)?.checklist.length ?? 0;
  const done = readChecklistDone(prep?.checklist_done, total).length;
  const href = `/jobs/${job.id}?tab=prep`;
  return (
    <li className="card card-pad flex min-w-0 flex-col">
      <div className="flex items-center gap-3">
        <CompanyLogo src={job.company_logo} name={job.company} size={44} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[16px] leading-[22px]"><Link href={`/jobs/${job.id}`} className="title-link">{job.company}</Link></h2>
          <p className="truncate text-[14px] leading-5 text-muted-foreground">{job.title}</p>
        </div>
        <StageBadge stage={job.stage} />
      </div>
      <p className={`mt-3 text-[14px] leading-5 [overflow-wrap:anywhere] ${TONE[status.tone]}`}>{status.text}</p>
      {prep && total > 0 && (
        <div className="mt-2 flex items-center gap-3 text-[13px] leading-[18px] text-muted-foreground">
          <Bar className="h-1.5" tone="ink" value={done / total} />
          <span>{done} dari {total} siap</span>
        </div>
      )}
      <div className="mt-auto pt-3.5 [&>span]:flex [&_.btn]:w-full">
        {busy ? (
          <p role="status" className="btn btn-lg cursor-default text-muted-foreground hover:bg-card">Lagi disiapin…</p>
        ) : prep ? (
          <Link href={href} className="btn btn-lg" aria-label={`Buka bahan ${job.company}, ${job.title}`}>Buka bahan</Link>
        ) : (
          <TaskButton type="prep" payload={{ jobId: job.id, stage: job.stage }} className="btn btn-lg" label={`Siapin bahan ${job.company}, ${job.title}`}>Siapin bahan</TaskButton>
        )}
      </div>
    </li>
  );
}
