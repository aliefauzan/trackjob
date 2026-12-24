import { BookOpen, ChevronRight, ExternalLink, RefreshCw, Star } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { setJobStage, toggleStar } from "@/app/actions";
import { ApplyButton, MarkSentButton, OpenFormButton } from "@/components/apply-button";
import { ApplyRunCard } from "@/components/apply-run-card";
import { ActionButton, PostedAgo, TaskButton } from "@/components/client";
import { BackLink } from "@/components/list-memory";
import { PrepView } from "@/components/prep-view";
import { Banner, Chip, CompanyLogo, due, EmptyState, Facts, fmtDate, fmtDateTime, fmtPosted, isDateOnly, Points, Score, SectionHead, STAGE_CHIP, Steps, Tabs, timeAgo } from "@/components/ui";
import { isOpen, latestApplyRuns, listMail } from "@/lib/apply-runs";
import { fitFor } from "@/lib/best-matches";
import { sourceLabel } from "@/lib/config";
import { eventLine, fitTag, foundVia, jobLevel, jobType, pay, place, skipReason } from "@/lib/job-text";
import { upgradeMarkdown } from "@/lib/markdown-html";
import { infoNotes, nextStep, type NextStep } from "@/lib/next-step";
import type { QuickFit } from "@/lib/quick-fit";
import * as repo from "@/lib/repo";
import { sanitizeJobHtml } from "@/lib/sanitize-html";
import { getConfig, safeJson } from "@/lib/settings";
import { STAGE_LABEL, type EventRow, type JobRow, type Match, type Stage } from "@/lib/types";
import { EditInfoButton, JobMenu, NoteButton, StageButton, type DialogJob } from "./dialogs";
import { Documents } from "./documents";
import { Messages } from "./messages";
import { People } from "./people";

const TABS = [
  { key: "overview", label: "Ringkasan" },
  { key: "documents", label: "CV dan surat" },
  { key: "prep", label: "Interview" },
  { key: "messages", label: "Pesan" },
  { key: "people", label: "Kontak" },
] as const;

const UNDECIDED: Stage[] = ["new", "shortlisted"];

export async function generateMetadata({ params }: PageProps<"/jobs/[id]">) {
  const { id } = await params;
  const job = Number.isInteger(Number(id)) ? await repo.getJob(Number(id)) : undefined;
  return { title: job ? `${job.title}, ${job.company}` : "Loker" };
}

export default async function JobPage({ params, searchParams }: PageProps<"/jobs/[id]">) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^\d+$/.test(id)) notFound();
  const job = await repo.getJob(Number(id));
  if (!job) notFound();
  const tab = TABS.find((t) => t.key === sp.tab)?.key ?? "overview";
  const [events, tasks, runs, tailoring] = await Promise.all([repo.listEvents(job.id), repo.activeTasksForJob(job.id), latestApplyRuns([job.id]), getConfig("tailoring")]);
  const run = runs.get(job.id);
  const busy = (type: string) => tasks.some((t) => t.type === type);
  const undecided = UNDECIDED.includes(job.stage);
  const step = nextStep(job, run);
  const dialogJob = pickDialogJob(job);

  return (
    <>
      {["new", "shortlisted", "skipped"].includes(job.stage) ? <BackLink href="/jobs" label="Loker" /> : <BackLink href="/lamaran" label="Lamaran" />}

      <header className="mb-4 flex flex-wrap items-center justify-between gap-x-5 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-[20rem] items-center gap-4">
          <CompanyLogo src={job.company_logo} name={job.company} size={60} />
          <div className="min-w-0">
            <h1 className="text-[22px] leading-7 font-semibold tracking-[-0.02em] text-balance [overflow-wrap:anywhere] lg:text-[28px] lg:leading-[34px]">{job.title}</h1>
            <p className="mt-0.5 text-[15px] leading-[21px] text-muted-foreground [overflow-wrap:anywhere]">
              {isWeb(job.company_url) ? <a href={job.company_url!} target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline">{job.company}</a> : job.company}
            </p>
          </div>
        </div>
        <HeaderActions job={job} dialogJob={dialogJob} formUrl={run && isOpen(run.status) ? (run.form_url ?? job.url) : job.url} />
      </header>

      <div className="mb-6"><StageLine job={job} events={events} /></div>

      {step && <NextStepCard step={step} job={job} formUrl={run?.form_url ?? job.url} fillBusy={busy("apply")} canFill={job.stage === "ready" && !(run && isOpen(run.status))} />}

      {/* On a phone Ringkasan lists the other tabs as rows, further down; inside a tab the pills lead back. */}
      <div className={`mb-6 ${tab === "overview" && !undecided ? "max-md:hidden" : ""}`}>
        <Tabs label="Bagian loker ini" items={TABS.map((t) => ({ href: `/jobs/${job.id}?tab=${t.key}`, label: t.label, active: t.key === tab }))} />
      </div>

      {/* Below lg both columns dissolve into one, so Info can sit between the score and the details. */}
      <div className="grid gap-3.5 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="min-w-0 max-lg:contents lg:space-y-3.5">
          {tab === "overview" && <Overview job={job} rating={busy("score")}>{run && <ApplyRunCard run={run} />}</Overview>}
          {tab === "documents" && <Documents job={job} cvHome={tailoring.cvHome} tailoring={busy("tailor")} />}
          {tab === "prep" && <Prep job={job} busy={busy("prep")} />}
          {tab === "messages" && <Messages job={job} writing={busy("message")} drafts={(await listMail(200)).filter((m) => m.job_id === job.id && m.kind === "draft" && !m.done)} />}
          {tab === "people" && <People job={job} contacts={await repo.listContacts(job.id)} drafting={tasks.filter((t) => t.type === "outreach").map((t) => Number((safeJson(t.payload) as { contactId?: number } | null)?.contactId))} />}
        </div>

        <aside aria-label="Info dan riwayat" className="min-w-0 max-lg:contents lg:space-y-3.5">
          <section className={`card card-pad ${tab === "overview" ? "max-lg:order-2" : "max-lg:order-6"}`}>
            <SectionHead title="Info" action={<EditInfoButton job={dialogJob} />} />
            <div className="mt-3.5"><Info job={job} match={repo.getMatch(job)} /></div>
          </section>
          {undecided && (
            <section className="card card-pad max-lg:order-7">
              <h2 className="text-[15px] leading-[21px] font-semibold">Udah lamar sendiri?</h2>
              <p className="mt-0.5 mb-3 text-[14px] leading-5 text-muted-foreground">Catat biar lo diingetin buat follow-up.</p>
              <MarkSentButton job={{ id: job.id, title: job.title, company: job.company, score: job.score }} />
            </section>
          )}
          <section id="riwayat" className="card card-pad scroll-mt-6 max-lg:order-8">
            <SectionHead title="Riwayat" action={<NoteButton jobId={job.id} />} />
            <History events={events} />
          </section>
        </aside>

        {tab === "overview" && !undecided && (
          <nav aria-label="Bagian lain" className="card px-5 max-lg:order-3 md:hidden">
            {[...TABS.slice(1).map((t) => ({ href: `/jobs/${job.id}?tab=${t.key}`, label: t.key === "prep" ? "Bahan interview" : t.label })), { href: "#riwayat", label: "Riwayat" }].map((x) => (
              <Link key={x.href} href={x.href} className="flex min-h-[50px] items-center justify-between border-t border-border text-[15px] font-medium first:border-t-0">
                {x.label} <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
              </Link>
            ))}
          </nav>
        )}
      </div>
    </>
  );
}

/** Only what the dialogs show: the posting itself stays on the server. */
function pickDialogJob(j: JobRow): DialogJob {
  const { id, title, company, stage, starred, url, salary, salary_offer, notes, interview_at, next_action_at, next_action_note, contact_name, contact_email, waiting_on, todo } = j;
  return { id, title, company, stage, starred, url, salary, salary_offer, notes, interview_at, next_action_at, next_action_note, contact_name, contact_email, waiting_on, todo };
}

function HeaderActions({ job, dialogJob, formUrl }: { job: JobRow; dialogJob: DialogJob; formUrl: string }) {
  const apply = { id: job.id, title: job.title, company: job.company, score: job.score };
  const grow = "max-md:flex-1";
  return (
    <div className="flex items-center gap-2 max-md:w-full max-md:flex-wrap">
      <JobMenu job={dialogJob} />
      {UNDECIDED.includes(job.stage) && (
        <>
          <ActionButton action={toggleStar.bind(null, job.id)} pressed={!!job.starred} className="btn btn-lg max-md:hidden md:order-2">
            <Star aria-hidden className={`size-4 ${job.starred ? "fill-amber-400 text-amber-500" : ""}`} strokeWidth={1.8} /> {job.starred ? "Disimpan" : "Simpan"}
          </ActionButton>
          <ActionButton action={setJobStage.bind(null, job.id, "skipped", "Skipped manually")} className={`btn btn-lg md:order-1 ${grow}`}>Lewati</ActionButton>
          <ApplyButton job={apply} className={`btn btn-primary btn-lg order-3 ${grow}`} />
        </>
      )}
      {job.stage === "ready" && (
        <>
          {formUrl && <OpenFormButton url={formUrl} className={`btn btn-lg ${grow}`} />}
          <MarkSentButton job={apply} className={`btn btn-primary btn-lg ${grow}`} />
        </>
      )}
      {job.stage === "skipped" && <ActionButton action={setJobStage.bind(null, job.id, "new", "Restored")} className={`btn btn-primary btn-lg ${grow}`}>Balikin ke Loker</ActionButton>}
      {!UNDECIDED.includes(job.stage) && !["ready", "skipped"].includes(job.stage) && <StageButton job={dialogJob} className={`btn btn-lg ${grow}`} />}
    </div>
  );
}

const STEP_AT: Partial<Record<Stage, number>> = { new: 0, shortlisted: 0, ready: 1, applied: 2, screening: 3, assessment: 3, interview_hr: 4, interview_user: 4, interview_final: 4, offer: 5, accepted: 5 };

function StageLine({ job, events }: { job: JobRow; events: EventRow[] }) {
  const at = STEP_AT[job.stage];
  if (at == null) {
    const last = events.find((e) => e.type === "stage" && e.to_stage === job.stage);
    return (
      <div className="flex flex-wrap items-center gap-2.5 text-[14px] leading-5 text-muted-foreground">
        <Chip tone={STAGE_CHIP[job.stage]}>{STAGE_LABEL[job.stage]}</Chip>
        <span>{fmtDate(job.stage_updated_at)}{job.stage === "skipped" ? `, ${skipReason(job.filter_reason ?? last?.message)}` : ""}</span>
      </div>
    );
  }
  const steps = ["Ketemu", "Siap dikirim", "Nunggu balasan", "Tes", "Interview", "Offer"];
  // The bar in use says exactly where: "Screening", "Interview user", "Diterima".
  if (at >= 3) steps[at] = STAGE_LABEL[job.stage];
  return <Steps label="Tahap lamaran" steps={steps} at={at} />;
}

function NextStepCard({ step, job, formUrl, canFill, fillBusy }: { step: NextStep; job: JobRow; formUrl: string; canFill: boolean; fillBusy: boolean }) {
  const when = due(step.dueAt);
  const cls = "btn btn-primary max-md:w-full";
  const action: ReactNode =
    step.action === "form" ? (formUrl ? <OpenFormButton url={formUrl} className={cls} /> : null)
    : step.action === "message" ? <Link href={`/jobs/${job.id}?tab=messages`} className={cls}>Tulis pesan</Link>
    : step.action === "prep" ? <Link href={`/jobs/${job.id}?tab=prep`} className={cls}>Buka bahan interview</Link>
    : step.action === "queue" ? <Link href={`/lamaran/kirim?job=${job.id}`} className={cls}>Lihat prosesnya</Link>
    : null;
  const fill = canFill && (
    <TaskButton type="apply" payload={{ jobId: job.id }} className="btn" confirm={job.cv_doc_url ? undefined : "Pastiin CV buat loker ini sudah ada. Lanjut isi form?"}>
      {fillBusy ? "Lagi ngisi form…" : job.apply_type === "easy_apply" ? "Bantu isi Easy Apply" : "Bantu isi form"}
    </TaskButton>
  );
  const buttons = action || fill ? <div className="flex flex-wrap gap-2 max-md:w-full">{fill}{action}</div> : null;
  if (step.tone !== "plain") {
    return (
      <div className="mb-6">
        <Banner tone={step.tone} title={step.title} action={buttons}>
          <span className="text-foreground">{[when && step.action === "prep" ? `${when.text}.` : null, step.detail].filter(Boolean).join(" ") || null}</span>
        </Banner>
      </div>
    );
  }
  return (
    <section className="card mb-6 flex flex-wrap items-center justify-between gap-x-5 gap-y-3 px-5 py-4">
      <div className="min-w-[min(100%,14rem)] flex-1">
        <h2 className="text-[16px] leading-[22px] font-semibold [overflow-wrap:anywhere]">{step.title}</h2>
        {step.detail && <p className="mt-0.5 text-[14px] leading-5 text-[#45413f] [overflow-wrap:anywhere]">{step.detail}</p>}
      </div>
      {when && <Chip tone={when.tone === "overdue" ? "red" : when.tone === "soon" ? "amber" : "gray"}>{when.text}</Chip>}
      {buttons}
    </section>
  );
}

// ---------------------------------------------------------------------------
// Ringkasan
// ---------------------------------------------------------------------------

async function Overview({ job, rating, children }: { job: JobRow; rating: boolean; children: ReactNode }) {
  const match = repo.getMatch(job);
  const estimate = match || job.score != null ? null : (await fitFor())(job);
  return (
    <>
      {children}
      {match ? <Rating job={job} match={match} rating={rating} />
        : estimate ? <Estimate job={job} fit={estimate} rating={rating} />
        : <ScoreCard job={job} text="Alasan nilainya nggak kesimpan. Nilai ulang buat lihat yang cocok dan yang kurang." button={<Rate job={job} rating={rating} />} />}
      <section className="card card-pad max-lg:order-5">
        <SectionHead title="Isi loker" action={job.url && <a href={job.url} target="_blank" rel="noreferrer" className="quiet-link">Buka aslinya <ExternalLink aria-hidden className="size-3.5" /></a>} />
        <div className="mt-3">
          {job.description_html ? (
            <div className="prose-job" dangerouslySetInnerHTML={{ __html: sanitizeJobHtml(upgradeMarkdown(job.description_html)) }} />
          ) : (
            <p className="text-[14px] leading-6 whitespace-pre-line text-muted-foreground">{job.description_text || "Isi lokernya nggak kesimpan. Buka aslinya buat baca lengkapnya."}</p>
          )}
        </div>
        {(job.industries || job.job_function || job.search_query) && (
          <div className="mt-5 border-t border-border pt-4">
            <Facts rows={[["Bidang", job.industries], ["Fungsi", job.job_function], ["Ketemu lewat", foundVia(job.search_query)]]} />
          </div>
        )}
      </section>
    </>
  );
}

function ScoreCard({ job, estimate, text, button }: { job: JobRow; estimate?: number; text: string; button: ReactNode }) {
  const [lead, rest] = splitLead(text);
  return (
    <section aria-label="Nilai kecocokan" className={`card card-pad flex flex-wrap items-center gap-x-6 gap-y-3 ${UNDECIDED.includes(job.stage) ? "max-lg:order-1" : "max-lg:order-4"}`}>
      <p className="shrink-0 max-md:flex max-md:items-baseline max-md:gap-1.5">
        <Score value={estimate ?? job.score} estimate={estimate != null} className="text-[24px] leading-[30px] tracking-[-0.02em] md:block md:text-[34px] md:leading-10" />
        <span className="text-[14px] leading-5 text-muted-foreground">{estimate != null ? "perkiraan" : "cocok"}</span>
      </p>
      <div className="min-w-[min(100%,14rem)] flex-1 text-[15px] leading-[23px]">
        <p>{lead}</p>
        {rest && (
          <details>
            <summary className="flex min-h-10 cursor-pointer items-center text-[14px] font-medium text-[#45413f] hover:text-foreground md:min-h-7">Baca lengkapnya</summary>
            <p>{rest}</p>
          </details>
        )}
      </div>
      {button}
    </section>
  );
}

/** Older ratings are a whole paragraph: show the first sentences, keep the rest one click away. */
function splitLead(text: string, max = 260): [lead: string, rest: string] {
  if (text.length <= max) return [text, ""];
  const cut = text.slice(0, max).search(/[.!?]\s(?!.*[.!?]\s)/);
  return cut < 60 ? [text, ""] : [text.slice(0, cut + 1), text.slice(cut + 2)];
}

const Rate = ({ job, rating, first }: { job: JobRow; rating: boolean; first?: boolean }) => (
  <TaskButton type="score" payload={{ jobIds: [job.id] }} className={first ? "btn btn-primary" : "btn"}>
    {!first && <RefreshCw aria-hidden className={`size-3.5 ${rating ? "animate-spin" : ""}`} />} {rating ? "Lagi dinilai…" : first ? "Nilai pakai AI" : job.score == null ? "Nilai" : "Nilai ulang"}
  </TaskButton>
);

/** Long skill lists read better as a few lines than as twenty. */
function shorten(items: string[], lines = 6): string[] {
  return items.length <= lines ? items : [...items.slice(0, lines - 1), items.slice(lines - 1).join(", ")];
}

function Rating({ job, match, rating }: { job: JobRow; match: Match; rating: boolean }) {
  const both = match.matchedSkills.length > 0 && match.missingSkills.length > 0;
  return (
    <>
      <ScoreCard job={job} text={match.summary || "Penjelasannya nggak kesimpan. Nilai ulang buat lihat alasannya."} button={<Rate job={job} rating={rating} />} />
      <div className={`grid gap-3.5 max-lg:order-3 ${both ? "md:grid-cols-2" : ""}`}>
        <Points tone="green" title="Yang cocok" items={shorten(match.matchedSkills)} />
        <Points tone="red" title="Yang kurang" items={shorten(match.missingSkills)} />
      </div>
      {match.redFlags.length > 0 && <div className="max-lg:order-4"><Points tone="amber" title="Perlu lo tau" items={match.redFlags} /></div>}
    </>
  );
}

function Estimate({ job, fit, rating }: { job: JobRow; fit: QuickFit; rating: boolean }) {
  if (!UNDECIDED.includes(job.stage)) {
    return <ScoreCard job={job} estimate={fit.score} text="Belum pernah dinilai AI. Angkanya cuma perkiraan dari kata kunci." button={<Rate job={job} rating={rating} />} />;
  }
  return (
    <>
      <ScoreCard job={job} estimate={fit.score} text="Belum dinilai AI. Ini perkiraan dari judul, skill di CV lo, lokasi, dan umur lokernya." button={<Rate job={job} rating={rating} first />} />
      <div className={`grid gap-3.5 max-lg:order-3 ${fit.matched.length && fit.gaps.length ? "md:grid-cols-2" : ""}`}>
        <Points tone="green" title="Yang cocok" items={shorten(fit.matched.map(fitTag))} />
        <Points tone="red" title="Yang bikin ragu" items={fit.gaps.map(fitTag)} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Info and Riwayat
// ---------------------------------------------------------------------------

const FIT_LEVEL = { under: "Lo di bawah levelnya", fit: "Pas buat lo", over: "Lo di atas levelnya", unknown: null } as const;

function Info({ job, match }: { job: JobRow; match: Match | null }) {
  const undecided = UNDECIDED.includes(job.stage);
  const sent = job.applied_at;
  const notes = infoNotes(job);
  const type = [...new Set([jobType(job.employment_type), jobLevel(job.seniority)].filter(Boolean))].join(", ");
  return (
    <>
      <Facts
        rows={[
          ["Interview", job.interview_at && fmtDateTime(job.interview_at)],
          ["Lokasi", place(job.location)],
          ["Gaji", pay(job.salary) ?? "Nggak ditulis"],
          ["Dibahas", job.salary_offer],
          ["Jenis", type || null],
          ["Level", undecided && match ? FIT_LEVEL[match.seniorityFit] : null],
          ["Bahasa", undecided && match ? (match.language === "id" ? "Indonesia" : "Inggris") : null],
          ["Diposting", job.posted_at ? <span key="p" suppressHydrationWarning>{fmtPosted(job.posted_at)} <PostedAgo iso={job.posted_at} className="font-normal text-muted-foreground" /></span> : null],
          ["Dikirim", sent && (isDateOnly(sent) ? fmtDate(sent) : fmtDateTime(sent))],
          ["Sumber", sourceLabel(job.source)],
          ["CV", job.cv_doc_url ? <a key="cv" href={job.cv_doc_url} target="_blank" rel="noreferrer" className="link">{job.cv_doc_label || "Tab CV"}</a> : null],
          ["Form", job.url ? <a key="f" href={job.url} target="_blank" rel="noreferrer" className="link" title={job.url}>{job.apply_type === "easy_apply" ? "LinkedIn Easy Apply" : hostOf(job.url)}</a> : null],
          ["Kontak", [job.contact_name, job.contact_email].filter(Boolean).join(", ") || null],
        ]}
      />
      {notes && (
        <details className="group mt-4 border-t border-border pt-3.5" open={notes.length < 240}>
          <summary className="cursor-pointer text-[14px] leading-5 text-muted-foreground">Catatan</summary>
          <p className="mt-1.5 text-[14px] leading-[22px] whitespace-pre-line [overflow-wrap:anywhere]">{notes}</p>
        </details>
      )}
    </>
  );
}

const HISTORY_SHOWN = 6;

function History({ events }: { events: EventRow[] }) {
  if (!events.length) return <p className="mt-3 text-[14px] text-muted-foreground">Belum ada riwayat.</p>;
  return (
    <>
      <EventList events={events.slice(0, HISTORY_SHOWN)} />
      {events.length > HISTORY_SHOWN && (
        <details>
          <summary className="mt-3 flex min-h-10 cursor-pointer items-center text-[14px] font-medium text-[#45413f] hover:text-foreground md:min-h-0">Lihat {events.length - HISTORY_SHOWN} lagi</summary>
          <EventList events={events.slice(HISTORY_SHOWN)} />
        </details>
      )}
    </>
  );
}

function EventList({ events }: { events: EventRow[] }) {
  return (
    <ol className="mt-3.5 space-y-3.5">
      {events.map((e) => {
        const line = eventLine(e);
        return (
          <li key={e.id} className="flex gap-3 text-[14px] leading-5">
            <time dateTime={e.at} title={fmtDateTime(e.at)} className="w-14 shrink-0 text-[13px] text-muted-foreground">{fmtDate(e.at)}</time>
            <div className="min-w-0 flex-1">
              <p className={`[overflow-wrap:anywhere] ${line.error ? "text-destructive" : "text-[#45413f]"}`}>{line.text}</p>
              {line.error && (
                <details className="text-[13px] text-muted-foreground"><summary className="cursor-pointer">Kenapa</summary><p className="[overflow-wrap:anywhere]">{line.error}</p></details>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------------------------
// Interview
// ---------------------------------------------------------------------------

async function Prep({ job, busy }: { job: JobRow; busy: boolean }) {
  const prep = await repo.latestPrep(job.id);
  if (!prep) {
    return (
      <EmptyState
        icon={<BookOpen />}
        title={busy ? "Bahan interview lagi disiapin" : "Bahan interview belum ada"}
        action={busy ? undefined : <TaskButton type="prep" payload={{ jobId: job.id, stage: job.stage }} className="btn btn-primary btn-lg">Siapin bahan interview</TaskButton>}
      >
        AI bakal riset perusahaannya, nebak pertanyaan, dan nyiapin jawaban dari pengalaman lo. Biasanya 2 sampai 5 menit.
      </EmptyState>
    );
  }
  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] text-muted-foreground">Disiapin buat {STAGE_LABEL[prep.stage as Stage] ?? prep.stage}, {timeAgo(prep.created_at)}</p>
        <TaskButton type="prep" payload={{ jobId: job.id, stage: job.stage }} className="btn">
          <RefreshCw aria-hidden className="size-3.5" /> {busy ? "Lagi dibikin ulang…" : "Bikin ulang"}
        </TaskButton>
      </div>
      <PrepView row={prep} />
    </div>
  );
}

/** Company links come from the job sites, so only web addresses become links. */
const isWeb = (url: string | null) => !!url && /^https?:\/\//i.test(url);

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
