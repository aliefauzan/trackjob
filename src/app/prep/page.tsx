import Link from "next/link";
import { BookOpen, CalendarClock } from "lucide-react";
import { TaskButton } from "@/components/client";
import { CompanyLogo, Empty, fmtDateTime, PageHeader, StageBadge } from "@/components/ui";
import * as repo from "@/lib/repo";
import { INTERVIEW_STAGES } from "@/lib/types";

export const metadata = { title: "Interview prep" };

export default async function PrepIndex() {
  const jobs = await repo.listJobs({ stages: [...INTERVIEW_STAGES, "offer"], sort: "recent" });
  jobs.sort((a, b) => (a.interview_at ?? "9999").localeCompare(b.interview_at ?? "9999"));
  const items = await Promise.all(jobs.map(async (job) => ({ job, prep: await repo.latestPrep(job.id) })));
  return (
    <>
      <PageHeader title="Interview Prep" subtitle="Everything for the applications that reached a conversation. Prep packs include live company research." />
      {jobs.length === 0 ? (
        <Empty>No interviews yet. When you move a job to Screening or an Interview stage on the Tracker, it shows up here with a prep pack.</Empty>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map(({ job: j, prep }) => {
            const done = prep ? (JSON.parse(prep.checklist_done) as number[]).length : 0;
            const total = prep ? (JSON.parse(prep.content).checklist?.length ?? 0) : 0;
            return (
              <div key={j.id} className="card card-pad flex min-w-0 gap-4">
                <CompanyLogo src={j.company_logo} name={j.company} size={44} />
                <div className="min-w-0 flex-1">
                  <Link href={`/jobs/${j.id}?tab=prep`} className="line-clamp-2 font-medium hover:underline">
                    {j.title}
                  </Link>
                  <div className="truncate text-sm text-zinc-600">{j.company}</div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <StageBadge stage={j.stage} />
                    {j.interview_at && (
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <CalendarClock className="size-3" /> {fmtDateTime(j.interview_at)}
                      </span>
                    )}
                  </div>
                  <div className="mt-3">
                    {prep ? (
                      <div className="flex items-center gap-3">
                        <div className="h-1.5 flex-1 rounded-full bg-zinc-100">
                          <div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
                        </div>
                        <span className="text-xs text-zinc-500 tabular-nums">
                          {done}/{total} done
                        </span>
                        <Link href={`/jobs/${j.id}?tab=prep`} className="btn btn-sm">
                          <BookOpen className="size-3" /> Open
                        </Link>
                      </div>
                    ) : (
                      <TaskButton type="prep" payload={{ jobId: j.id, stage: j.stage }} className="btn btn-sm btn-primary">
                        Build prep pack
                      </TaskButton>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
