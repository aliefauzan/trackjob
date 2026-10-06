import Link from "next/link";
import path from "node:path";
import { Download, Eye, MousePointerClick } from "lucide-react";
import { setJobStage } from "@/app/actions";
import { ActionButton, TaskButton } from "@/components/client";
import { CompanyLogo, Empty, PageHeader, ScoreBadge, timeAgo } from "@/components/ui";
import * as repo from "@/lib/repo";
import { getConfig, safeJson } from "@/lib/settings";

export default function QueuePage() {
  const jobs = repo.listJobs({ stages: ["ready"], sort: "score" });
  const limit = getConfig("automation").dailyApplyLimit;
  const usedToday = repo.countAppliesToday();

  return (
    <>
      <PageHeader
        title="Approval Queue"
        subtitle={
          <>
            Tailored applications waiting for your OK. The assistant fills LinkedIn forms, but <strong>you</strong> click Submit. Today: {usedToday}/{limit} assisted applies.
          </>
        }
      />
      {jobs.length === 0 ? (
        <Empty>
          Nothing waiting. Tailor a job from <Link href="/jobs" className="underline">Discover</Link>, or let the pipeline auto-tailor top matches.
        </Empty>
      ) : (
        <div className="space-y-4">
          {jobs.map((j) => {
            const cv = repo.latestDocument(j.id, "cv");
            const cl = repo.latestDocument(j.id, "cover_letter");
            const changes = (safeJson(cv?.changes_json) as string[] | null) ?? [];
            const match = repo.getMatch(j);
            return (
              <div key={j.id} className="card card-pad">
                <div className="flex flex-wrap items-start gap-4">
                  <CompanyLogo src={j.company_logo} name={j.company} size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Link href={`/jobs/${j.id}`} className="font-medium hover:underline">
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
                    {match && <p className="mt-2 text-sm text-zinc-600">{match.summary}</p>}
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
                  <div className="flex flex-col items-end gap-2">
                    <div className="flex gap-2">
                      <Link href={`/jobs/${j.id}?tab=documents`} className="btn btn-sm">
                        <Eye className="size-3" /> Review
                      </Link>
                      {cv?.pdf_path && (
                        <a className="btn btn-sm" href={`/api/files?name=${encodeURIComponent(path.basename(cv.pdf_path))}`} target="_blank" rel="noreferrer">
                          <Download className="size-3" /> CV
                        </a>
                      )}
                      {cl?.pdf_path && (
                        <a className="btn btn-sm" href={`/api/files?name=${encodeURIComponent(path.basename(cl.pdf_path))}`} target="_blank" rel="noreferrer">
                          <Download className="size-3" /> Letter
                        </a>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <ActionButton action={setJobStage.bind(null, j.id, "skipped", "Rejected in approval queue")} className="btn btn-ghost btn-sm">
                        Skip
                      </ActionButton>
                      <ActionButton action={setJobStage.bind(null, j.id, "applied", "Applied manually")} className="btn btn-sm">
                        Mark applied
                      </ActionButton>
                      <TaskButton type="apply" payload={{ jobId: j.id }} className="btn btn-accent btn-sm">
                        <MousePointerClick className="size-3" /> Apply with assistant
                      </TaskButton>
                    </div>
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
