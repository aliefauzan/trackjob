import Link from "next/link";
import { Download, ExternalLink, Eye, MousePointerClick } from "lucide-react";
import { applyAllEasyApply, setJobStage } from "@/app/actions";
import { ActionButton, TaskButton } from "@/components/client";
import { CompanyLogo, Empty, PageHeader, ScoreBadge, timeAgo } from "@/components/ui";
import * as repo from "@/lib/repo";
import { CoverageBadge } from "@/components/coverage";
import { cv2Schema, docChanges, readCv2Report } from "@/lib/cv/cv2";
import { safeJson } from "@/lib/settings";
import { fileHref } from "@/lib/cv/files";
import { getConfig } from "@/lib/settings";

export default async function QueuePage() {
  const [jobs, automation, usedToday] = await Promise.all([
    repo.listJobs({ stages: ["ready"], sort: "score" }), getConfig("automation"), repo.countAppliesToday(),
  ]);
  const items = await Promise.all(jobs.map(async (job) => ({
    job,
    cv: await repo.latestDocument(job.id, "cv"),
    cl: await repo.latestDocument(job.id, "cover_letter"),
  })));
  const limit = automation.dailyApplyLimit;
  const easy = jobs.filter((job) => job.apply_type === "easy_apply").length;

  return (
    <>
      <PageHeader
        title="Approval Queue"
        subtitle={
          <>
            Tailored applications waiting for your OK. The assistant fills LinkedIn forms, but <strong>you</strong> click Submit. Today: {usedToday}/{limit} assisted applies.
          </>
        }
        actions={
          easy > 1 && (
            <ActionButton
              action={applyAllEasyApply}
              className="btn btn-accent"
              confirm={`Open the apply assistant for ${Math.min(easy, Math.max(0, limit - usedToday))} Easy Apply jobs, one after another, on the laptop? You still click Submit on each.`}
            >
              <MousePointerClick className="size-3.5" /> Apply all Easy Apply ({easy})
            </ActionButton>
          )
        }
      />
      {jobs.length === 0 ? (
        <Empty>
          Nothing waiting. Tailor a job from <Link href="/jobs" className="underline">Discover</Link>, or let the pipeline auto-tailor top matches.
        </Empty>
      ) : (
        <div className="space-y-4">
          {items.map(({ job: j, cv, cl }) => {
            const report = readCv2Report(cv?.changes_json);
            const changes = docChanges(cv?.changes_json);
            const match = repo.getMatch(j);
            return (
              <article key={j.id} className="card card-pad relative overflow-hidden transition duration-200 hover:border-emerald-900/15 hover:shadow-[0_16px_42px_rgba(23,32,29,0.07)] before:absolute before:top-0 before:bottom-0 before:left-0 before:w-1 before:bg-emerald-700/70">
                <div className="flex flex-wrap items-start gap-4">
                  <CompanyLogo src={j.company_logo} name={j.company} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/jobs/${j.id}`} className="font-semibold tracking-[-0.01em] text-zinc-900 hover:text-emerald-800">
                        {j.title}
                      </Link>
                      <ScoreBadge score={j.score} />
                      {j.apply_type === "easy_apply" ? (
                        <span className="badge bg-blue-50 text-blue-700">Easy Apply</span>
                      ) : (
                        <span className="badge bg-zinc-100 text-zinc-600">Company site</span>
                      )}
                    </div>
                    <div className="text-sm text-zinc-600">
                      {j.company} · {j.location} · posted {timeAgo(j.posted_at)}
                    </div>
                    {match && <p className="mt-3 max-w-4xl line-clamp-3 text-sm leading-6 text-zinc-600 sm:line-clamp-none">{match.summary}</p>}
                    {report && (
                      <div className="mt-2">
                        <CoverageBadge report={report} cv={cv ? (cv2Schema.safeParse(safeJson(cv.content)).data ?? null) : null} />
                      </div>
                    )}
                    {changes.length > 0 && (
                      <details className="mt-2 text-sm">
                        <summary className="cursor-pointer text-zinc-500">{changes.length} CV changes</summary>
                        <ul className="mt-1 list-disc pl-5 text-zinc-600">
                          {changes.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                  <div className="flex w-full flex-col gap-2 rounded-xl bg-zinc-50/75 p-2 sm:w-auto sm:items-end">
                    <div className="flex flex-wrap gap-2">
                      <Link href={`/jobs/${j.id}?tab=documents`} className="btn btn-sm">
                        <Eye className="size-3" /> Review
                      </Link>
                      {cv?.pdf_path && (
                        <a className="btn btn-sm" href={fileHref(cv.pdf_path)!} target="_blank" rel="noreferrer">
                          <Download className="size-3" /> CV
                        </a>
                      )}
                      {cl?.pdf_path && (
                        <a className="btn btn-sm" href={fileHref(cl.pdf_path)!} target="_blank" rel="noreferrer">
                          <Download className="size-3" /> Letter
                        </a>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <ActionButton action={setJobStage.bind(null, j.id, "skipped", "Rejected in approval queue")} className="btn btn-ghost btn-sm">
                        Skip
                      </ActionButton>
                      <ActionButton action={setJobStage.bind(null, j.id, "applied", "Applied manually")} className="btn btn-sm">
                        Mark applied
                      </ActionButton>
                      {j.apply_type === "easy_apply" || !j.url ? (
                        <TaskButton type="apply" payload={{ jobId: j.id }} className="btn btn-accent btn-sm">
                          <MousePointerClick className="size-3" /> Apply with assistant
                        </TaskButton>
                      ) : (
                        <>
                          <a className="btn btn-accent btn-sm" href={j.url} target="_blank" rel="noreferrer">
                            <ExternalLink className="size-3" /> Open posting
                          </a>
                          <TaskButton type="apply" payload={{ jobId: j.id }} className="btn btn-sm">
                            <MousePointerClick className="size-3" /> Assistant
                          </TaskButton>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
