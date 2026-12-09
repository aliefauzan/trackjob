import Link from "next/link";
import type { ReactNode } from "react";
import { Check, Download, ExternalLink, Eye, MousePointerClick, FileText } from "lucide-react";
import { applyAllEasyApply, setJobStage } from "@/app/actions";
import { ActionButton, TaskButton } from "@/components/client";
import { CompanyLogo, Empty, PageHeader, ScoreBadge } from "@/components/ui";
import * as repo from "@/lib/repo";
import { CoverageBadge } from "@/components/coverage";
import { cv2Schema, docChanges, readCv2Report } from "@/lib/cv/cv2";
import { safeJson } from "@/lib/settings";
import { fileHref } from "@/lib/cv/files";
import { getConfig } from "@/lib/settings";

export const metadata = { title: "Apply" };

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
        note="Step 2 of 3: you upload the CV and press submit yourself."
        title="Apply"
        subtitle={
          <>
            Your CV is tailored for these jobs. For each one: check the CV, open the form, submit it yourself, then mark it as sent. Assisted applies today: {usedToday}/{limit}.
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
        <Empty title="Nothing to send">
          Tailor a CV for a job in <Link href="/jobs" className="font-medium link">Find jobs</Link> and it lands here.
        </Empty>
      ) : (
        <div className="space-y-5">
          {items.map(({ job: j, cv, cl }) => {
            const report = readCv2Report(cv?.changes_json);
            const changes = docChanges(cv?.changes_json);
            const match = repo.getMatch(j);
            const assisted = j.apply_type === "easy_apply" || !j.url;
            return (
              <article key={j.id} className="card overflow-hidden">
                <div className="flex items-start gap-4 p-5 sm:p-6">
                  <CompanyLogo src={j.company_logo} name={j.company} size={48} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-[15px] font-semibold">
                        <Link href={`/jobs/${j.id}`} className="title-link">
                          {j.title}
                        </Link>
                      </h3>
                      <ScoreBadge score={j.score} />
                    </div>
                    <div className="mt-0.5 text-[13px] text-zinc-500">
                      {j.company}
                      {j.location && <> · {j.location}</>}
                      {j.salary && <> · {j.salary}</>}
                      {" · "}
                      {j.apply_type === "easy_apply" ? "LinkedIn Easy Apply" : "Company website"}
                    </div>
                    {j.notes && <p className="mt-2 max-w-3xl text-[13px] leading-5 text-zinc-600">{j.notes}</p>}
                    {match && <p className="mt-2 max-w-3xl line-clamp-2 text-[13px] leading-5 text-zinc-600">{match.summary}</p>}
                    {report && (
                      <div className="mt-2">
                        <CoverageBadge report={report} cv={cv ? (cv2Schema.safeParse(safeJson(cv.content)).data ?? null) : null} />
                      </div>
                    )}
                    {changes.length > 0 && (
                      <details className="mt-2 text-[13px]">
                        <summary className="cursor-pointer text-zinc-500">What changed in the CV ({changes.length})</summary>
                        <ul className="mt-1 list-disc pl-5 text-zinc-600">
                          {changes.map((c, i) => (
                            <li key={i}>{c}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                </div>

                {/* The apply flow, in order */}
                <ol className="grid border-t border-border bg-muted lg:grid-cols-3 lg:divide-x lg:divide-border">
                  <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3 lg:border-b-0">
                    <Step n={1}>Check the CV</Step>
                    <div className="flex flex-wrap gap-1.5">
                      {j.cv_doc_url ? (
                        <a className="btn btn-sm btn-primary" href={j.cv_doc_url} target="_blank" rel="noreferrer" aria-label={`Open the CV for ${j.title} at ${j.company} in Google Docs`} title={j.cv_doc_label ?? undefined}>
                          <FileText className="size-3" /> CV in Docs
                        </a>
                      ) : (
                        <Link href={`/jobs/${j.id}?tab=documents`} className="btn btn-sm" aria-label={`Link the Google Docs CV for ${j.title} at ${j.company}`}>
                          <FileText className="size-3" /> Link Docs CV
                        </Link>
                      )}
                      <Link href={`/jobs/${j.id}?tab=documents`} className="btn btn-sm" aria-label={`Review documents for ${j.title} at ${j.company}`}><Eye className="size-3" /> Review</Link>
                      {cv?.pdf_path && (
                        <a className="btn btn-sm" href={fileHref(cv.pdf_path)!} target="_blank" rel="noreferrer" aria-label={`Download CV PDF for ${j.title} at ${j.company}`}><Download className="size-3" /> PDF</a>
                      )}
                      {cl?.pdf_path && (
                        <a className="btn btn-sm" href={fileHref(cl.pdf_path)!} target="_blank" rel="noreferrer" aria-label={`Download cover letter PDF for ${j.title} at ${j.company}`}><Download className="size-3" /> Letter</a>
                      )}
                    </div>
                  </li>
                  <li className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3 lg:border-b-0">
                    <Step n={2}>Fill the form</Step>
                    {assisted ? (
                      <TaskButton type="apply" payload={{ jobId: j.id }} className="btn btn-sm" label={`Start the apply assistant for ${j.title} at ${j.company}`}>
                        <MousePointerClick className="size-3" /> Assistant
                      </TaskButton>
                    ) : (
                      <a className="btn btn-sm" href={j.url} target="_blank" rel="noreferrer" aria-label={`Open the application form for ${j.title} at ${j.company} (new tab)`}>
                        <ExternalLink className="size-3" /> Open form
                      </a>
                    )}
                  </li>
                  <li className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                    <Step n={3}>Submitted?</Step>
                    <div className="flex flex-wrap gap-1.5">
                      <ActionButton action={setJobStage.bind(null, j.id, "skipped", "Skipped in Apply")} className="btn btn-ghost btn-sm" label={`Not applying to ${j.title} at ${j.company}`}>
                        Not applying
                      </ActionButton>
                      <ActionButton action={setJobStage.bind(null, j.id, "applied", "Applied manually")} className="btn btn-primary btn-sm" label={`Mark ${j.title} at ${j.company} as sent`}>
                        <Check className="size-3" /> Mark sent
                      </ActionButton>
                    </div>
                  </li>
                </ol>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2 text-[13px] font-medium whitespace-nowrap text-zinc-700">
      <span aria-hidden className="flex size-5 items-center justify-center rounded bg-muted text-[11px] font-bold text-foreground">{n}</span>
      {children}
    </span>
  );
}
