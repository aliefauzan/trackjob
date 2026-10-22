import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, BookOpen, Download, ExternalLink, FileText, MousePointerClick, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import { addNote, deleteJob, runTask, saveDocument, setJobStage, updateJobDetails } from "@/app/actions";
import { ActionButton, StageSelect, TaskButton } from "@/components/client";
import { CopyButton, CvEditor, TextDocEditor } from "@/components/cv-editor";
import { PrepView } from "@/components/prep-view";
import { Card, CompanyLogo, Empty, fmtDateTime, ScoreBadge, StageBadge, timeAgo } from "@/components/ui";
import { CoverageReport } from "@/components/coverage";
import { cv2Schema, docChanges, isCv2, readCv2Report, renderCv2Html } from "@/lib/cv/cv2";
import { fileHref } from "@/lib/cv/files";
import { renderCvHtml } from "@/lib/cv/render";
import { MESSAGE_KINDS } from "@/lib/llm/prompts";
import * as repo from "@/lib/repo";
import { safeJson } from "@/lib/settings";
import { People } from "./people";
import { cvSchema, STAGE_LABEL, type DocumentRow } from "@/lib/types";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "documents", label: "CV & Cover letter" },
  { key: "prep", label: "Interview prep" },
  { key: "messages", label: "Messages" },
  { key: "people", label: "People" },
] as const;

export default async function JobPage({ params, searchParams }: PageProps<"/jobs/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  const job = await repo.getJob(Number(id));
  if (!job) notFound();
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "overview";
  const match = repo.getMatch(job);
  const [cvDoc, clDoc, prep, events, tasks, documents] = await Promise.all([
    repo.latestDocument(job.id, "cv"), repo.latestDocument(job.id, "cover_letter"), repo.latestPrep(job.id),
    repo.listEvents(job.id), repo.activeTasksForJob(job.id), repo.listDocuments(job.id),
  ]);
  const busy = (type: string) => tasks.some((t) => t.type === type);
  const messages = documents.filter((d) => d.kind === "message");
  const contacts = tab === "people" ? await repo.listContacts(job.id) : [];
  const drafting = tasks.filter((t) => t.type === "outreach").map((t) => Number((safeJson(t.payload) as { contactId?: number } | null)?.contactId));
  const toLocalInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

  return (
    <>
      <Link href="/jobs" className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 transition hover:text-emerald-800">
        <ArrowLeft className="size-3.5" /> Back to Discover
      </Link>
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start gap-4">
        <CompanyLogo src={job.company_logo} name={job.company} size={56} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[1.75rem] leading-tight font-semibold tracking-[-0.035em] text-zinc-950 sm:text-[2rem]">{job.title}</h1>
            <ScoreBadge score={job.score} />
            <StageBadge stage={job.stage} />
          </div>
          <div className="mt-1 text-sm text-zinc-600">
            {job.company_url ? (
              <a href={job.company_url} target="_blank" rel="noreferrer" className="hover:underline">
                {job.company}
              </a>
            ) : (
              job.company
            )}{" "}
            · {job.location ?? "—"} {job.seniority && `· ${job.seniority}`} {job.employment_type && `· ${job.employment_type}`}
          </div>
          <div className="mt-0.5 text-xs text-zinc-400">
            posted {timeAgo(job.posted_at)} · found {timeAgo(job.scraped_at)} · {job.applicants ?? "applicants n/a"} ·{" "}
            {job.apply_type === "easy_apply" ? "Easy Apply" : job.apply_type === "external" ? "applies on company site" : "apply type unknown"}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {job.url && (
            <a href={job.url} target="_blank" rel="noreferrer" className="btn">
              <ExternalLink className="size-3.5" /> Open posting
            </a>
          )}
          <StageSelect jobId={job.id} stage={job.stage} />
        </div>
      </div>

      {/* Primary next action */}
      <NextAction job={job} hasCv={!!cvDoc} busy={busy} />

      <div className="mb-6 flex max-w-full gap-1 overflow-x-auto rounded-xl border border-black/[0.055] bg-white/70 p-1.5 shadow-[0_6px_22px_rgba(23,32,29,0.025)]">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/jobs/${job.id}?tab=${t.key}`}
            className={`shrink-0 rounded-lg px-3 py-2 text-[13px] transition ${t.key === tab ? "bg-zinc-900 font-medium text-white shadow-sm" : "text-zinc-500 hover:bg-white hover:text-zinc-950"}`}
          >
            {t.label}
            {t.key === "prep" && prep && <span className="ml-1 text-emerald-600">●</span>}
          </Link>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          {tab === "overview" && (
            <>
              {match ? (
                <Card title={`Fit analysis — ${match.verdict}`} action={<TaskButton type="score" payload={{ jobIds: [job.id] }} className="btn btn-sm btn-ghost"><RefreshCw className="size-3" /> Re-score</TaskButton>}>
                  <p className="text-sm text-zinc-700">{match.summary}</p>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <SkillList label="You have" items={match.matchedSkills} tone="bg-emerald-50 text-emerald-700" />
                    <SkillList label="Missing" items={match.missingSkills} tone="bg-red-50 text-red-700" />
                  </div>
                  {match.redFlags.length > 0 && (
                    <div className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                      <div className="mb-1 flex items-center gap-1.5 font-medium">
                        <AlertTriangle className="size-4" /> Heads-up
                      </div>
                      <ul className="list-disc pl-5">
                        {match.redFlags.map((f) => (
                          <li key={f}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="mt-3 text-xs text-zinc-400">Seniority fit: {match.seniorityFit} · posting language: {match.language}</div>
                </Card>
              ) : (
                <Card>
                  <div className="flex items-center justify-between gap-4">
                    <p className="muted">Not scored yet.</p>
                    <TaskButton type="score" payload={{ jobIds: [job.id] }} className="btn">
                      Score against my CV
                    </TaskButton>
                  </div>
                </Card>
              )}
              <Card title="Job description">
                {job.description_html ? (
                  <div className="prose-job" dangerouslySetInnerHTML={{ __html: job.description_html }} />
                ) : (
                  <p className="muted whitespace-pre-line">{job.description_text ?? "No description captured."}</p>
                )}
                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-1 text-xs text-zinc-500">
                  {job.industries && <span>Industry: {job.industries}</span>}
                  {job.job_function && <span>Function: {job.job_function}</span>}
                  {job.search_query && <span>Found by: {job.search_query}</span>}
                </div>
              </Card>
            </>
          )}

          {tab === "documents" && <Documents jobId={job.id} cvDoc={cvDoc} clDoc={clDoc} tailoring={busy("tailor")} />}

          {tab === "prep" &&
            (prep ? (
              <>
                <div className="flex items-center justify-between">
                  <p className="text-xs text-zinc-500">
                    Prepared for {STAGE_LABEL[prep.stage as keyof typeof STAGE_LABEL] ?? prep.stage} · {timeAgo(prep.created_at)}
                  </p>
                  <TaskButton type="prep" payload={{ jobId: job.id, stage: job.stage }} className="btn btn-sm">
                    <RefreshCw className="size-3" /> Regenerate for current stage
                  </TaskButton>
                </div>
                <PrepView row={prep} />
              </>
            ) : (
              <Card>
                <div className="py-6 text-center">
                  <BookOpen className="mx-auto size-8 text-zinc-300" />
                  <p className="mt-2 text-sm text-zinc-600">
                    Company research, likely questions with STAR answers from your CV, a 60-second pitch, questions to ask, and a checklist.
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">Generated automatically when you move a job to an interview stage. Takes ~2–5 minutes (live web research).</p>
                  <div className="mt-4">
                    <TaskButton type="prep" payload={{ jobId: job.id, stage: job.stage }} className="btn btn-primary">
                      {busy("prep") ? "Researching…" : "Build prep pack now"}
                    </TaskButton>
                  </div>
                </div>
              </Card>
            ))}

          {tab === "messages" && <Messages jobId={job.id} messages={messages} />}
          {tab === "people" && <People job={job} contacts={contacts} drafting={drafting} />}
        </div>

        {/* Sidebar */}
        <div className="space-y-6 lg:sticky lg:top-24 lg:self-start">
          <Card title="Details">
            <form action={updateJobDetails.bind(null, job.id)} className="space-y-3">
              <div>
                <label className="label">Interview date & time</label>
                <input type="datetime-local" name="interview_at" defaultValue={toLocalInput(job.interview_at)} className="input" />
              </div>
              <div>
                <label className="label">Next action</label>
                <input name="next_action_note" defaultValue={job.next_action_note ?? ""} placeholder="e.g. Send portfolio to recruiter" className="input" />
                <input type="datetime-local" name="next_action_at" defaultValue={toLocalInput(job.next_action_at)} className="input mt-1.5" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label">Contact</label>
                  <input name="contact_name" defaultValue={job.contact_name ?? ""} className="input" />
                </div>
                <div>
                  <label className="label">Contact email</label>
                  <input name="contact_email" defaultValue={job.contact_email ?? ""} className="input" />
                </div>
              </div>
              <div>
                <label className="label">Salary offered / discussed</label>
                <input name="salary_offer" defaultValue={job.salary_offer ?? ""} className="input" />
              </div>
              <div>
                <label className="label">Notes</label>
                <textarea name="notes" defaultValue={job.notes ?? ""} rows={4} className="input" />
              </div>
              <button className="btn w-full">Save details</button>
            </form>
          </Card>

          <Card title="Timeline">
            <form action={addNote.bind(null, job.id)} className="mb-4 flex gap-2">
              <input name="note" placeholder="Add a note (e.g. HR called)" className="input" />
              <button className="btn">Add</button>
            </form>
            <ol className="space-y-3 border-l border-zinc-200 pl-4">
              {events.map((e) => (
                <li key={e.id} className="relative text-sm">
                  <span className={`absolute top-1.5 -left-[21px] size-2.5 rounded-full border-2 border-white ${e.type === "stage" ? "bg-zinc-900" : e.type === "note" ? "bg-sky-500" : e.type === "interview" ? "bg-amber-500" : "bg-zinc-300"}`} />
                  {e.type === "stage" ? (
                    <span>
                      Moved to <strong>{STAGE_LABEL[e.to_stage as keyof typeof STAGE_LABEL] ?? e.to_stage}</strong>
                      {e.message && <span className="text-zinc-500"> — {e.message}</span>}
                    </span>
                  ) : (
                    <span className={e.type === "system" ? "text-zinc-500" : ""}>{e.message}</span>
                  )}
                  <div className="text-xs text-zinc-400">{fmtDateTime(e.at)}</div>
                </li>
              ))}
            </ol>
          </Card>

          <div className="flex justify-end">
            <ActionButton action={deleteJob.bind(null, job.id)} className="btn btn-danger btn-sm" confirm="Delete this job and all its documents?">
              <Trash2 className="size-3" /> Delete job
            </ActionButton>
          </div>
        </div>
      </div>
    </>
  );
}

function NextAction({ job, hasCv, busy }: { job: NonNullable<Awaited<ReturnType<typeof repo.getJob>>>; hasCv: boolean; busy: (t: string) => boolean }) {
  let content: React.ReactNode = null;
  if (["new", "shortlisted"].includes(job.stage)) {
    content = (
      <>
        <span>Interested? Generate a CV and cover letter tailored to this role.</span>
        <div className="flex flex-wrap gap-2">
          <ActionButton action={setJobStage.bind(null, job.id, "skipped", "Skipped manually")} className="btn">
            Not for me
          </ActionButton>
          <TaskButton type="tailor" payload={{ jobId: job.id }} className="btn btn-primary">
            <Sparkles className="size-3.5" /> {busy("tailor") ? "Tailoring…" : "Tailor CV & cover letter"}
          </TaskButton>
        </div>
      </>
    );
  } else if (job.stage === "ready") {
    content = (
      <>
        <span>
          Documents ready. <Link href={`/jobs/${job.id}?tab=documents`} className="underline">Review them</Link>, then let the assistant open LinkedIn and fill the form — you click Submit.
        </span>
        <div className="flex flex-wrap gap-2">
          <ActionButton action={setJobStage.bind(null, job.id, "applied", "Applied manually")} className="btn">
            I applied myself
          </ActionButton>
          <TaskButton type="apply" payload={{ jobId: job.id }} className="btn btn-accent" confirm={hasCv ? undefined : "No tailored CV yet — continue without one?"}>
            <MousePointerClick className="size-3.5" /> {busy("apply") ? "Assistant running…" : "Apply with assistant"}
          </TaskButton>
        </div>
      </>
    );
  }
  if (!content) return null;
  return <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-900/10 bg-[linear-gradient(135deg,rgba(255,255,255,0.95),rgba(233,245,241,0.78))] px-5 py-4 text-sm shadow-[0_10px_30px_rgba(23,32,29,0.035)]">{content}</div>;
}

function SkillList({ label, items, tone }: { label: string; items: string[]; tone: string }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className="flex flex-wrap gap-1">
        {items.length ? items.map((s) => <span key={s} className={`badge font-normal ${tone}`}>{s}</span>) : <span className="text-xs text-zinc-400">—</span>}
      </div>
    </div>
  );
}

function pdfLink(doc: DocumentRow | undefined, download = false) {
  return fileHref(doc?.pdf_path, download);
}

function Documents({ jobId, cvDoc, clDoc, tailoring }: { jobId: number; cvDoc?: DocumentRow; clDoc?: DocumentRow; tailoring: boolean }) {
  if (!cvDoc) {
    return (
      <Card>
        <div className="py-6 text-center">
          <FileText className="mx-auto size-8 text-zinc-300" />
          <p className="mt-2 text-sm text-zinc-600">No tailored documents yet.</p>
          <div className="mt-4">
            <TaskButton type="tailor" payload={{ jobId }} className="btn btn-primary">
              <Sparkles className="size-3.5" /> {tailoring ? "Tailoring…" : "Tailor CV & cover letter"}
            </TaskButton>
          </div>
        </div>
      </Card>
    );
  }
  const content = safeJson(cvDoc.content);
  const cv2 = isCv2(content) ? cv2Schema.safeParse(content) : null;
  const report = readCv2Report(cvDoc.changes_json);
  const cv = cv2 ? null : cvSchema.safeParse(content);
  const changes = docChanges(cvDoc.changes_json);
  return (
    <>
      <Card
        title="Tailored CV"
        action={
          <div className="flex gap-2">
            {pdfLink(cvDoc) && (
              <a className="btn btn-sm" href={pdfLink(cvDoc, true)!}>
                <Download className="size-3" /> PDF
              </a>
            )}
            <TaskButton type="tailor" payload={{ jobId }} className="btn btn-sm" confirm="Generate a fresh version? Your edits stay in the previous version.">
              <RefreshCw className="size-3" /> Regenerate
            </TaskButton>
          </div>
        }
      >
        {report && (
          <div className="mb-4">
            <CoverageReport report={report} cv={cv2?.success ? cv2.data : null} />
          </div>
        )}
        {cv2?.success && (
          <>
            <iframe srcDoc={renderCv2Html(cv2.data)} className="h-[760px] w-full rounded-lg border border-zinc-200 bg-white" title="CV preview" />
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium">Edit this CV (JSON)</summary>
              <p className="mt-2 text-xs text-zinc-500">
                Saving re-renders the PDF and re-runs the coverage check. Wording you want in every future CV belongs in the content library in Portfolio_V3.
              </p>
              <div className="mt-2">
                <TextDocEditor
                  initial={JSON.stringify(cv2.data, null, 2)}
                  onSave={async (json) => {
                    "use server";
                    return saveDocument(cvDoc.id, json);
                  }}
                />
              </div>
            </details>
          </>
        )}
        {!report && changes.length > 0 && (
          <div className="mb-4 rounded-lg bg-zinc-50 p-3">
            <div className="label">What was changed from your master CV</div>
            <ul className="list-disc space-y-0.5 pl-5 text-sm text-zinc-700">
              {changes.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </div>
        )}
        {cv?.success && (
          <>
            <iframe srcDoc={renderCvHtml(cv.data)} className="h-[640px] w-full rounded-lg border border-zinc-200 bg-white" title="CV preview" />
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium">Edit this CV</summary>
              <div className="mt-3">
                <CvEditor
                  initial={cv.data}
                  saveLabel="Save & re-render PDF"
                  onSave={async (json) => {
                    "use server";
                    return saveDocument(cvDoc.id, json);
                  }}
                />
                <p className="mt-2 text-xs text-zinc-500">
                  Found a wording you like better than your master CV?{" "}
                  <span className="text-zinc-700">Copy it into Profile so future CVs use it too.</span>
                </p>
              </div>
            </details>
          </>
        )}
      </Card>
      {clDoc && (
        <Card
          title="Cover letter"
          action={
            pdfLink(clDoc) && (
              <a className="btn btn-sm" href={pdfLink(clDoc, true)!}>
                <Download className="size-3" /> PDF
              </a>
            )
          }
        >
          <TextDocEditor
            initial={clDoc.content}
            onSave={async (text) => {
              "use server";
              return saveDocument(clDoc.id, text);
            }}
          />
        </Card>
      )}
    </>
  );
}

function Messages({ jobId, messages }: { jobId: number; messages: DocumentRow[] }) {
  return (
    <>
      <Card title="Write a message">
        <form
          action={async (fd: FormData) => {
            "use server";
            await runTask("message", { jobId, kind: String(fd.get("kind")), context: String(fd.get("context") ?? "") });
          }}
          className="space-y-3"
        >
          <div className="grid gap-2 sm:grid-cols-2">
            {Object.entries(MESSAGE_KINDS).map(([k, desc], i) => (
              <label key={k} className="flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-200 p-3 text-sm has-checked:border-zinc-900">
                <input type="radio" name="kind" value={k} defaultChecked={i === 0} className="mt-0.5" />
                <span>
                  <span className="font-medium capitalize">{k.replace("_", " ")}</span>
                  <span className="block text-xs text-zinc-500">{desc}</span>
                </span>
              </label>
            ))}
          </div>
          <textarea name="context" rows={3} className="input" placeholder="Optional context: who you talked to, what was discussed, the offer amount…" />
          <button className="btn btn-primary">Generate</button>
        </form>
      </Card>
      {messages.length === 0 ? (
        <Empty>No messages yet.</Empty>
      ) : (
        messages.map((m) => (
          <Card key={m.id} title={<span className="capitalize">{m.title}</span>} action={<CopyButton text={m.content} />}>
            <p className="text-sm leading-relaxed whitespace-pre-line text-zinc-700">{m.content}</p>
            <div className="mt-2 text-xs text-zinc-400">{timeAgo(m.created_at)}</div>
          </Card>
        ))
      )}
    </>
  );
}
