import Link from "next/link";
import { Check, Download, ExternalLink, FileText, MousePointerClick } from "lucide-react";
import type { ReactNode } from "react";
import { applyAllEasyApply, setJobStage } from "@/app/actions";
import { ApplyButton, AssistantIcon, CopyLine, MarkSentButton, OpenFormButton, type ApplyJob } from "@/components/apply-button";
import { ApplyRunCard } from "@/components/apply-run-card";
import { ActionButton, TaskButton } from "@/components/client";
import { Banner, Chip, CompanyLogo, EmptyState, num, PageHead, StageBadge, timeAgo } from "@/components/ui";
import { SEND_GROUPS, sendGroup, sortMine, type SendGroup } from "@/lib/applications";
import { applyCommand, ASSISTANT_LABEL, isApplyLost, isOpen, jobNumber, latestApplyRuns } from "@/lib/apply-runs";
import { webUrl } from "@/lib/chrome-tab";
import { DOCS_TAB_LIMIT, DOCS_TAB_WARN } from "@/lib/config";
import { docChanges, readCv2Report, type CheckResult } from "@/lib/cv/cv2";
import { fileHref } from "@/lib/cv/files";
import { noteText } from "@/lib/job-text";
import * as repo from "@/lib/repo";
import { getConfig } from "@/lib/settings";
import { APPLY_STEPS, type ApplyRun, type ApplyStep, type JobRow } from "@/lib/types";
import { resumeRun, stopRun } from "../actions";
import { AutoRefresh } from "./auto-refresh";

export const metadata = { title: "Kirim lamaran" };

const asApplyJob = (j: JobRow): ApplyJob => ({ id: j.id, title: j.title, company: j.company, score: j.score });
const kirim = (id: number) => `/lamaran/kirim?job=${id}`;

export default async function KirimPage({ searchParams }: PageProps<"/lamaran/kirim">) {
  const sp = await searchParams;
  const asked = jobNumber(sp.job);
  const [ready, runs, automation, usedToday, docs] = await Promise.all([
    repo.listJobs({ stages: ["ready"], sort: "score", limit: 1000 }), latestApplyRuns(), getConfig("automation"), repo.countAppliesToday(), getConfig("cv_docs"),
  ]);

  // A run can be open on a job that is not at "ready" (it was moved by hand meanwhile): show it too.
  const known = new Set(ready.map((j) => j.id));
  const strays = [...runs.values()].filter((r) => sendGroup(r) !== "none" && !known.has(r.job_id)).map((r) => r.job_id);
  const jobs = [...ready, ...(await Promise.all(strays.map((id) => repo.getJob(id)))).filter((j) => j != null && ["new", "shortlisted"].includes(j.stage)) as JobRow[]];
  const groups = SEND_GROUPS.map((g) => ({ ...g, jobs: jobs.filter((j) => sendGroup(runs.get(j.id)) === g.key).sort((a, b) => sortMine(a, b, runs)) }));
  const count = Object.fromEntries(groups.map((g) => [g.key, g.jobs.length])) as Record<SendGroup, number>;

  const other = asked && !jobs.some((j) => j.id === asked) ? await repo.getJob(asked) : undefined;
  // A deleted job or a broken address: show the list, not somebody else's application.
  const gone = sp.job !== undefined && !other && !jobs.some((j) => j.id === asked);
  const wanted = gone ? null : asked;
  const selected = jobs.find((j) => j.id === wanted) ?? other ?? groups.flatMap((g) => g.jobs)[0];
  const run = selected ? runs.get(selected.id) : undefined;
  const group = sendGroup(run);
  const lost = !!run && isApplyLost(run);
  /** The first report can also be that it is impossible, for example because the posting is closed. */
  const failed = !!other && ["new", "shortlisted"].includes(other.stage) && run?.status === "failed";
  /** The command was just pasted; the first report moves the job to Siap dikirim. */
  const waiting = !!other && ["new", "shortlisted"].includes(other.stage) && !failed;
  const left = Math.max(0, automation.dailyApplyLimit - usedToday);
  const easy = ready.filter((j) => j.apply_type === "easy_apply" && sendGroup(runs.get(j.id)) === "none").length;

  const head = pageTitle({ group: wanted && selected && !other ? group : null, waiting, failed, lost, count });
  const docsFull = docs.tabs >= DOCS_TAB_WARN || docs.waiting.length > 0;

  if (!selected) {
    return (
      <>
        <PageHead back={{ href: "/lamaran", label: "Lamaran" }} title="Nggak ada yang perlu dikirim" sub="Semua lamaran yang disiapin sudah terkirim" />
        <EmptyState icon={<Check />} title="Semua sudah beres" action={<Link href="/jobs" className="btn btn-lg btn-primary">Lihat loker</Link>}>
          Klik Lamar di loker yang cocok. Prosesnya kelihatan di sini.
        </EmptyState>
      </>
    );
  }

  return (
    <>
      {/* A run that is lost or waits for the user can go on by itself: the assistant reports again. */}
      {(waiting || failed || (run && isOpen(run.status) && group !== "ready")) && <AutoRefresh every={lost || failed || group === "needs_you" ? 15_000 : 5000} />}
      <PageHead
        back={{ href: "/lamaran", label: "Lamaran" }}
        title={head.title}
        sub={head.sub}
        actions={easy > 1 && (
          <ActionButton
            action={applyAllEasyApply}
            confirm={`Buka bantuan isi form buat ${Math.min(easy, left)} loker Easy Apply di laptop, satu per satu? Lo tetap yang klik kirim di tiap form.`}
          >
            <MousePointerClick aria-hidden className="size-3.5" /> Bantu isi semua Easy Apply ({easy})
          </ActionButton>
        )}
      />

      {gone && (
        <div className="mb-4">
          <Banner tone="amber" title="Loker itu nggak ketemu">Mungkin sudah dihapus. Ini lamaran lain yang belum dikirim.</Banner>
        </div>
      )}
      {docsFull && (
        <div className="mb-4">
          <Banner tone="amber" title={docs.tabs >= DOCS_TAB_LIMIT ? `Google Docs penuh, ${docs.tabs} tab` : `Google Docs hampir penuh, ${docs.tabs} dari ${DOCS_TAB_LIMIT} tab`} action={<Link href="/profile" className="btn btn-primary">Pilih tab</Link>}>
            {docs.waiting.length > 0 ? `${docs.waiting.join(", ")} belum bisa dibuat. ` : ""}Pilih tab lama yang boleh dihapus.
          </Banner>
        </div>
      )}
      {count.ready > 0 && (
        <div className={`mb-4 lg:hidden ${wanted ? "hidden" : ""}`}>
          <Banner tone="amber" title="Form-nya kebuka di Chrome laptop lo">Kirim dari laptop, lalu tandai di sini.</Banner>
        </div>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3.5 lg:grid-cols-[19.4rem_minmax(0,1fr)]">
        <nav aria-label="Lamaran yang mau dikirim" className={`card p-2 pt-0 ${wanted ? "max-lg:hidden" : ""}`}>
          {groups.filter((g) => g.jobs.length > 0).map((g) => (
            <section key={g.key} aria-labelledby={`grup-${g.key}`}>
              <h2 id={`grup-${g.key}`} className="px-2.5 pt-4 pb-2 text-[13px] leading-[18px] font-medium text-[#45413f]">{g.label}, {num(g.jobs.length)}</h2>
              <ul className="space-y-0.5">
                {g.jobs.map((j) => (
                  <li key={j.id} className="flex items-center gap-2">
                    <Link
                      href={kirim(j.id)}
                      scroll={false}
                      aria-current={j.id === selected.id ? "true" : undefined}
                      className="flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-[10px] px-2.5 py-2 hover:bg-hover lg:aria-[current]:bg-recessed"
                    >
                      <CompanyLogo src={j.company_logo} name={j.company} size={34} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] leading-5 font-medium">{j.company}</span>
                        <span className={`block truncate text-[13px] leading-[18px] ${runs.get(j.id) && isApplyLost(runs.get(j.id)!) ? "text-warning" : "text-muted-foreground"}`}>{rowLine(j, runs.get(j.id))}</span>
                      </span>
                    </Link>
                    {g.key === "ready" && <span className="pr-2 lg:hidden"><MarkSentButton job={asApplyJob(j)} label="Terkirim" /></span>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>

        <div className={wanted ? "" : "max-lg:hidden"}>
          {wanted && <Link href="/lamaran/kirim" scroll={false} className="link mb-3 inline-flex min-h-10 items-center lg:hidden">Lihat semua yang mau dikirim</Link>}
          {other && !waiting && !failed ? <Elsewhere job={other} /> : (
            <Detail job={selected} run={run} group={group} lost={lost} waiting={waiting} usedToday={usedToday} limit={automation.dailyApplyLimit} />
          )}
        </div>
      </div>
    </>
  );
}

function pageTitle({ group, waiting, failed, lost, count }: { group: SendGroup | null; waiting: boolean; failed: boolean; lost: boolean; count: Record<SendGroup, number> }): { title: string; sub: string } {
  if (waiting) return { title: "Nunggu asisten mulai", sub: "Halaman ini berubah sendiri begitu asisten lapor" };
  if (failed) return { title: "Asisten gagal nyiapin ini", sub: "Alasannya ada di bawah" };
  const at = group ?? SEND_GROUPS.find((g) => count[g.key] > 0)?.key ?? "none";
  if (at === "ready") return { title: `${num(count.ready)} lamaran tinggal klik kirim`, sub: "Form-nya sudah diisi asisten di Chrome" };
  if (at === "needs_you") return { title: "Asisten butuh lo sebentar", sub: "Ada langkah yang cuma boleh lo kerjain sendiri" };
  if (at === "working") return lost
    ? { title: "Asisten terputus", sub: "Nggak ada kabar lebih dari 30 menit. Sesinya mungkin ketutup" }
    : { title: "Lamaran lo lagi disiapin", sub: "Lo boleh lanjut kerjain yang lain. Halaman ini berubah sendiri" };
  return { title: `${num(count.none)} lamaran belum dikirim`, sub: "Suruh asisten, atau isi form-nya sendiri dari sini" };
}

/** Second line in the list: what the row waits for, else the role. */
function rowLine(job: JobRow, run: ApplyRun | undefined): string {
  if (run && isApplyLost(run)) return "Terputus";
  if (sendGroup(run) === "needs_you") return run!.needs ?? job.title;
  if (sendGroup(run) === "none") return job.todo ?? job.title;
  return job.title;
}

/** Opened from an old link or right after marking it as sent. */
function Elsewhere({ job }: { job: JobRow }) {
  const sent = !!job.applied_at || !["new", "shortlisted", "ready", "skipped"].includes(job.stage);
  return (
    <EmptyState icon={<Check />} title={sent ? `Lamaran ${job.company} sudah tercatat` : `${job.company} nggak jadi dilamar`} action={(
      <div className="flex flex-wrap justify-center gap-2">
        <Link href={`/jobs/${job.id}`} className="btn btn-lg">Buka detailnya</Link>
        <Link href="/lamaran/kirim" className="btn btn-lg btn-primary">Lanjut ke berikutnya</Link>
      </div>
    )}>
      {job.title}. <span className="ml-1 inline-flex align-middle"><StageBadge stage={job.stage} /></span>
    </EmptyState>
  );
}

type State = "done" | "now" | "later";

function Step({ n, state, title, sub, children }: { n: number; state: State; title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <li className="flex gap-4 border-t border-border py-5" aria-current={state === "now" ? "step" : undefined}>
      <span className={`flex size-8 shrink-0 items-center justify-center rounded-full text-[14px] font-semibold ${{ done: "bg-tone-green text-success", now: "bg-foreground text-white", later: "bg-recessed text-muted-foreground" }[state]}`}>
        {state === "done" ? <><Check aria-hidden className="size-4" strokeWidth={2.2} /><span className="sr-only">Beres:</span></> : n}
      </span>
      <div className="min-w-0 flex-1">
        <h3 className={`text-[16px] leading-[22px] font-semibold ${state === "later" ? "text-muted-foreground" : ""}`}>{title}</h3>
        {sub && <div className="mt-0.5 text-[14px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{sub}</div>}
        {children && <div className="mt-2.5 flex flex-wrap items-start gap-2">{children}</div>}
      </div>
    </li>
  );
}

async function Detail({ job, run, group, lost, waiting, usedToday, limit }: { job: JobRow; run: ApplyRun | undefined; group: SendGroup; lost: boolean; waiting: boolean; usedToday: number; limit: number }) {
  const [cv, letter] = await Promise.all([repo.latestDocument(job.id, "cv"), repo.latestDocument(job.id, "cover_letter")]);
  const match = repo.getMatch(job);
  const files = { job, cvPdf: fileHref(cv?.pdf_path), letterPdf: fileHref(letter?.pdf_path), made: !!cv };
  const open = run && group !== "none" ? run : undefined;

  return (
    <article className="card px-5 sm:px-[26px]" aria-labelledby="lamaran-dipilih">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 py-[26px] max-sm:py-5">
        <CompanyLogo src={job.company_logo} name={job.company} size={52} />
        <div className="min-w-0 flex-1 basis-52">
          <h2 id="lamaran-dipilih" className="text-[20px] leading-[26px] font-semibold tracking-[-0.012em] [overflow-wrap:anywhere]">
            <Link href={`/jobs/${job.id}`} className="hover:underline">{job.title}</Link>
          </h2>
          <p className="text-[14px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{[job.company, job.location, job.score == null ? null : `${job.score}% cocok`, job.salary].filter(Boolean).join(", ")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {open && (
            <span className="inline-flex h-[34px] items-center gap-2 rounded-full bg-recessed pr-3.5 pl-1.5 text-[13px] font-medium text-[#45413f]">
              <AssistantIcon id={open.assistant} size={22} /> {group === "working" && !lost ? "Dikerjain" : "Disiapin"} {ASSISTANT_LABEL[open.assistant]}
            </span>
          )}
          {group === "working" && <ActionButton action={stopRun.bind(null, job.id)} className="btn btn-danger">Berhenti</ActionButton>}
          {!waiting && (
            <span aria-label={`Nggak jadi lamar ${job.title} di ${job.company}`} role="group">
              <ActionButton action={setJobStage.bind(null, job.id, "skipped", "Nggak jadi dilamar")}>Nggak jadi</ActionButton>
            </span>
          )}
        </div>
      </header>

      {group === "needs_you" && open && <NeedsYou job={job} run={open} />}
      {lost && <Continue job={job} title="Asistennya terputus" text={`Laporan terakhir ${timeAgo(open!.last_report_at)}. Kalau sesinya masih kebuka, biarin aja. Kalau sudah ketutup, tempel lagi perintah ini.`} />}
      {waiting && <Continue job={job} title="Belum ada laporan dari asisten" text="Sudah ditempel? Tunggu sebentar. Kalau belum, tempel ini ke asisten di folder TrackJob." />}

      {group === "ready" && open ? <ReadySteps run={open} {...files} />
        : open ? <RunSteps run={open} {...files} />
          : waiting ? null
            : <ByHand {...files} usedToday={usedToday} limit={limit} closed={run} report={cv?.changes_json} />}

      {open && group !== "ready" && (open.answers.length > 0 || open.blanks.length > 0) && <div className="border-t border-border py-5"><ApplyRunCard run={open} /></div>}
      {(job.next_action_note || job.notes || match) && (
        <details open={group === "none" && !!job.next_action_note} className="border-t border-border py-4 text-[14px] leading-5">
          <summary className="flex min-h-10 cursor-pointer items-center font-medium">Catatan dan kecocokan</summary>
          <div className="space-y-2 pb-2 text-[#45413f] [overflow-wrap:anywhere]">
            {job.next_action_note && <p className="whitespace-pre-line">{noteText(job.next_action_note)}</p>}
            {job.notes && <p className="whitespace-pre-line">{noteText(job.notes)}</p>}
            {match && <p>{match.summary}</p>}
          </div>
        </details>
      )}
    </article>
  );
}

function NeedsYou({ job, run }: { job: JobRow; run: ApplyRun }) {
  const formUrl = run.form_url && webUrl(run.form_url) ? run.form_url : null;
  return (
    <div className="mb-5 rounded-[14px] bg-tone-red p-5">
      <p className="text-[18px] leading-6 font-semibold text-destructive [overflow-wrap:anywhere]">{run.needs ?? "Asisten nunggu lo"}</p>
      <p className="mt-1 text-[14px] leading-5 text-[#45413f]">Kata sandi dan kode verifikasi lo ketik sendiri. Kalau sudah, klik Sudah beres, lalu bilang ke asisten buat lanjut.</p>
      <div className="mt-3.5 flex flex-wrap items-start gap-2">
        {formUrl && <OpenFormButton url={formUrl} className="btn btn-lg btn-primary" />}
        <ActionButton action={resumeRun.bind(null, job.id)} className={`btn btn-lg ${formUrl ? "" : "btn-primary"}`}>Sudah beres</ActionButton>
      </div>
    </div>
  );
}

function Continue({ job, title, text }: { job: JobRow; title: string; text: string }) {
  return (
    <div className="mb-5 rounded-[14px] bg-tone-amber p-5">
      <p className="text-[15px] leading-[21px] font-semibold text-warning">{title}</p>
      <p className="mt-0.5 mb-3 text-[14px] leading-5 text-[#45413f]">{text}</p>
      <CopyLine text={applyCommand(job.id)} />
    </div>
  );
}

interface Files {
  job: JobRow;
  cvPdf: string | null;
  letterPdf: string | null;
  /** TrackJob made a CV for this job, with or without a PDF. */
  made: boolean;
}

function CvButtons({ job, cvPdf, letterPdf, made }: Files) {
  const at = `${job.title} di ${job.company}`;
  return (
    <>
      {job.cv_doc_url && <a className="btn" href={job.cv_doc_url} target="_blank" rel="noreferrer" aria-label={`Buka CV buat ${at} di Google Docs (tab baru)`}><ExternalLink aria-hidden className="size-3.5" /> Buka di Google Docs</a>}
      {cvPdf && <a className="btn" href={cvPdf} target="_blank" rel="noreferrer" aria-label={`PDF CV buat ${at} (tab baru)`}><Download aria-hidden className="size-3.5" /> PDF CV</a>}
      {letterPdf && <a className="btn" href={letterPdf} target="_blank" rel="noreferrer" aria-label={`PDF surat buat ${at} (tab baru)`}><Download aria-hidden className="size-3.5" /> PDF surat</a>}
      <Link href={`/jobs/${job.id}?tab=documents`} className="btn" aria-label={`${made ? "Cek CV dan surat" : "Sambungin CV Google Docs"} buat ${at}`}><FileText aria-hidden className="size-3.5" /> {made ? "Cek CV dan surat" : job.cv_doc_url ? "Ganti CV" : "Sambungin CV"}</Link>
    </>
  );
}

const cvName = ({ job, made }: Files) => job.cv_doc_label ?? (job.cv_doc_url ? "CV di Google Docs" : made ? "CV dari TrackJob" : null);
const cvTitle = ({ job }: Files) => (job.cv_doc_url ? "CV jadi di Google Docs" : "CV sudah jadi");

function ReadySteps({ run, ...files }: Files & { run: ApplyRun }) {
  const formUrl = run.form_url && webUrl(run.form_url) ? run.form_url : null;
  const name = cvName(files);
  const filled = run.answers.length || run.blanks.length;
  return (
    <ol>
      <Step n={1} state={name ? "done" : "later"} title={name ? cvTitle(files) : "CV belum dicatat"} sub={name ?? "Asisten nggak nyebut CV mana yang dipakai"}><CvButtons {...files} /></Step>
      <Step n={2} state="done" title="Form diisi dan dicek ulang" sub={filled ? `${num(run.answers.length)} jawaban diisi${run.blanks.length ? `, ${num(run.blanks.length)} dikosongin` : ""}` : "Asisten nggak nyimpen daftar jawabannya"}>
        {filled > 0 && (
          <details className="w-full">
            <summary className="btn cursor-pointer list-none [&::-webkit-details-marker]:hidden">Lihat semua jawaban</summary>
            <div className="mt-3"><ApplyRunCard run={run} /></div>
          </details>
        )}
      </Step>
      <Step n={3} state="now" title="Lo klik kirim di form-nya" sub={formUrl ? "Tab-nya masih kebuka di Chrome lo. Cek sebentar, lalu kirim. Kalau minta login, login pakai akun lo sendiri." : "Cari tab form-nya di Chrome. Cek sebentar, lalu kirim."}>
        {formUrl && <OpenFormButton url={formUrl} className="btn btn-lg btn-primary" />}
      </Step>
      <Step n={4} state="later" title="Bilang kalau sudah terkirim" sub="TrackJob nyatat CV, gaji, dan tanggalnya"><MarkSentButton job={asApplyJob(files.job)} className="btn btn-lg" /></Step>
    </ol>
  );
}

const RUN_STEPS: Record<ApplyStep, { title: string; now: string; after: string }> = {
  read: { title: "Baca loker", now: "Lagi baca syarat dan skill yang diminta", after: "Syarat dan skill yang diminta" },
  cv: { title: "Bikin CV", now: "Lagi nyusun CV yang pas buat loker ini", after: "CV yang pas buat loker ini" },
  form: { title: "Isi form di Chrome", now: "Lagi ngisi pakai Bank jawaban lo. CV ikut diupload", after: "Pakai Bank jawaban lo. CV ikut diupload" },
  audit: { title: "Cek ulang semua isian", now: "Lagi ngecek kolom wajib, pilihan, dan file satu-satu", after: "Kolom wajib, pilihan, dan file dicek lagi satu-satu" },
  send: { title: "Lo cek dan klik kirim", now: "Asisten nggak pernah klik kirim", after: "Asisten nggak pernah klik kirim" },
};

function RunSteps({ run, ...files }: Files & { run: ApplyRun }) {
  const at = APPLY_STEPS.indexOf(run.step);
  const name = cvName(files);
  const done = (key: ApplyStep) => (key === "cv" && name ? name : RUN_STEPS[key].after);
  return (
    <>
      <ol>
        {APPLY_STEPS.map((key, i) => {
          const state: State = i < at ? "done" : i === at ? "now" : "later";
          return (
            <Step key={key} n={i + 1} state={state} title={RUN_STEPS[key].title} sub={state !== "now" ? done(key) : isApplyLost(run) ? "Terakhir sampai sini" : run.status !== "working" ? "Berhenti dulu di sini, nunggu lo" : RUN_STEPS[key].now}>
              {key === "cv" && name && <CvButtons {...files} />}
            </Step>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border py-4">
        <p className="text-[13px] leading-[18px] text-muted-foreground">Laporan terakhir {timeAgo(run.last_report_at)}</p>
        <MarkSentButton job={asApplyJob(files.job)} />
      </div>
    </>
  );
}

/** Without an assistant: everything the old Apply page could do. */
function ByHand({ usedToday, limit, closed, report, ...files }: Files & { usedToday: number; limit: number; closed: ApplyRun | undefined; report: string | null | undefined }) {
  const { job } = files;
  const name = cvName(files);
  const cv2 = readCv2Report(report);
  const changes = docChanges(report);
  const url = webUrl(job.url) ? job.url : null;
  // The same rule as before: LinkedIn Easy Apply, or a job without an address, goes through the helper.
  const assisted = job.apply_type === "easy_apply" || !url;
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-muted px-5 py-4">
        <p className="min-w-0 flex-1 basis-60 text-[14px] leading-5">
          <span className="block text-[15px] leading-[21px] font-semibold">{closed?.status === "failed" ? "Asisten gagal nyiapin ini" : closed?.status === "stopped" ? "Asisten sudah diberhentiin" : "Mau dikerjain asisten?"}</span>
          <span className="text-[#45413f]">{closed?.status === "failed" && closed.needs ? closed.needs : "Asisten bikin CV dan ngisi form. Lo tinggal cek dan klik kirim."}</span>
        </p>
        <ApplyButton job={asApplyJob(job)} />
      </div>
      <h3 className="pb-3 text-[14px] leading-5 font-medium text-muted-foreground">Atau kerjain sendiri</h3>
      <ol>
        <Step n={1} state={name ? "done" : "now"} title={name ? cvTitle(files) : "Siapin CV"} sub={name ?? "Belum ada CV yang dicatat buat loker ini"}>
          <CvButtons {...files} />
          {!files.made && !job.cv_doc_url && <TaskButton type="tailor" payload={{ jobId: job.id }} label={`Siapin CV buat ${job.title} di ${job.company}`}>Siapin CV</TaskButton>}
          {cv2?.check && <div className="flex w-full flex-wrap gap-1.5">{coverageChips(cv2.check)}</div>}
          {changes.length > 0 && (
            <details className="w-full text-[14px] leading-5">
              <summary className="flex min-h-10 cursor-pointer items-center text-muted-foreground">Yang diubah di CV ({changes.length})</summary>
              <ul className="list-disc space-y-1 pl-5 text-[#45413f]">{changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </details>
          )}
        </Step>
        <Step n={2} state={name ? "now" : "later"} title="Isi form-nya" sub={assisted ? `Bantuan isi Easy Apply jalan di laptop. Hari ini kepakai ${usedToday} dari ${limit}` : "Kebuka di tab baru. Upload CV dari langkah 1"}>
          {assisted && (
            <TaskButton type="apply" payload={{ jobId: job.id }} confirm={name ? undefined : "Belum ada CV buat loker ini. Lanjut tanpa CV?"} label={`Bantu isi form ${job.title} di ${job.company}`}>
              <MousePointerClick aria-hidden className="size-3.5" /> Bantu isi Easy Apply
            </TaskButton>
          )}
          {url && <a className="btn" href={url} target="_blank" rel="noreferrer" aria-label={`Buka form ${job.title} di ${job.company} (tab baru)`}><ExternalLink aria-hidden className="size-3.5" /> Buka form</a>}
        </Step>
        <Step n={3} state="later" title="Bilang kalau sudah terkirim" sub="TrackJob nyatat CV, gaji, dan tanggalnya"><MarkSentButton job={asApplyJob(job)} className="btn btn-lg" /></Step>
      </ol>
    </>
  );
}

/** The CV check in short: how many requirements it covers, its length, and bullets with a number. */
function coverageChips(c: CheckResult): ReactNode {
  const q = c.quantified;
  return (
    <>
      <Chip tone={c.pass ? "green" : "amber"}>{c.covered} dari {c.supportable} syarat masuk CV</Chip>
      {c.gaps > 0 && <Chip tone="amber">{c.gaps} syarat belum lo punya</Chip>}
      {c.pages != null && <Chip>{c.pages} halaman</Chip>}
      {q && q.total > 0 && <Chip>{q.withNumber} dari {q.total} poin ada angkanya</Chip>}
    </>
  );
}
