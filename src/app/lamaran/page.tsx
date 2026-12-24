import Form from "next/form";
import Link from "next/link";
import { ChevronRight, FileText, Mail, Plus, Search, Send, X } from "lucide-react";
import { CompanyLogo, EmptyState, fmtDate, num, PageHead, SectionHead, SortHeader, Tabs } from "@/components/ui";
import { canSend, COLUMNS, columnOf, DONE_STAGES, matchesSearch, nextStep, OPEN_STAGES, sendGroup, sortMine, sortWaiting, type ColumnKey } from "@/lib/applications";
import { latestApplyRuns } from "@/lib/apply-runs";
import { FIRST_DIR, readSort, sortJobs, type SortDir, type SortKey } from "@/lib/job-sort";
import * as repo from "@/lib/repo";
import { waitingOn } from "@/lib/turn";
import { STAGE_LABEL, type ApplyRun, type JobRow, type Stage } from "@/lib/types";
import { Board, type BoardCard } from "./board";
import { ListStage } from "./list-stage";
import { StepLine, stepWhen } from "./next-step";

export const metadata = { title: "Lamaran" };

type View = "board" | "list" | "done";
/** `show` values of the old Track page that mean the same thing here. */
const SHOW = new Set<string>(COLUMNS.map((c) => c.key));
const SORTS: SortKey[] = ["title", "status", "applied", "next"];

export default async function LamaranPage({ searchParams }: PageProps<"/lamaran">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const show = typeof sp.show === "string" && SHOW.has(sp.show) ? (sp.show as ColumnKey) : null;
  const view: View = sp.view === "done" || sp.show === "closed" ? "done" : sp.view === "list" || show ? "list" : "board";
  const sorted = SORTS.includes(sp.sort as SortKey) ? readSort(sp, "next") : null;

  // Skipped jobs that were never sent belong to Loker. Load the sent ones apart, so thousands of
  // skipped postings cannot push real applications past the row limit.
  const [allOpen, closed, skippedSent] = await Promise.all([
    repo.listJobs({ stages: OPEN_STAGES, sort: "recent", limit: 2000 }),
    repo.listJobs({ stages: DONE_STAGES.filter((s) => s !== "skipped"), sort: "recent", limit: 2000 }),
    repo.listJobs({ stages: ["skipped"], appliedOnly: true, sort: "recent", limit: 500 }),
  ]);
  const allDone = [...closed, ...skippedSent];
  const runs = await latestApplyRuns(allOpen.filter((j) => j.stage === "ready").map((j) => j.id));

  if (!allOpen.length && !allDone.length) {
    return (
      <>
        <PageHead title="Lamaran" sub="Belum ada lamaran" />
        <EmptyState icon={<Send />} title="Belum ada lamaran" action={<Link href="/jobs" className="btn btn-lg btn-primary">Lihat loker</Link>}>
          Pilih loker yang cocok, siapin CV, lalu lamarannya muncul di sini.
        </EmptyState>
      </>
    );
  }

  const open = allOpen.filter((j) => matchesSearch(j, q));
  const done = allDone.filter((j) => matchesSearch(j, q));
  const inColumn = (key: ColumnKey) => open.filter((j) => columnOf(j.stage) === key);
  const ready = allOpen.filter((j) => j.stage === "ready");
  const sendable = ready.filter((j) => canSend(runs.get(j.id))).length;
  const filled = allOpen.filter((j) => sendGroup(runs.get(j.id)) === "ready").length;

  const url = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams();
    const all = { view: view === "board" ? null : view, show, q: q || null, sort: sorted?.key ?? null, dir: sorted?.dir ?? null, ...patch };
    for (const [k, v] of Object.entries(all)) if (v) p.set(k, v);
    return p.size ? `/lamaran?${p}` : "/lamaran";
  };
  const viewHref = (v: View) => url({ view: v === "board" ? null : v, show: null, sort: null, dir: null });
  const sortHref = (key: string, dir: SortDir) => url({ view: view === "done" ? "done" : "list", sort: key, dir });

  const listed = show ? inColumn(show) : open;
  const order = (jobs: JobRow[], byDefault: (a: JobRow, b: JobRow) => number) => (sorted ? sortJobs(jobs, sorted.key, sorted.dir, null) : [...jobs].sort(byDefault));
  const mine = order(listed.filter((j) => waitingOn(j) === "me"), (a, b) => sortMine(a, b, runs));
  const waiting = order(listed.filter((j) => waitingOn(j) !== "me"), sortWaiting);
  const list = { runs, sort: sorted, href: sortHref };

  const outcome = DONE_STAGES.map((s) => ({ stage: s, jobs: order(done.filter((j) => j.stage === s), sortWaiting) })).filter((g) => g.jobs.length > 0);
  const nothing = <p className="card px-6 py-10 text-center text-[15px] text-muted-foreground">{q ? <>Nggak ada lamaran yang cocok sama &ldquo;{q}&rdquo;.</> : "Belum ada lamaran di sini."}</p>;

  return (
    <>
      <PageHead
        title={view === "done" ? `${num(allDone.length)} lamaran sudah selesai` : `${num(allOpen.length)} lamaran masih jalan`}
        sub={view === "done" ? doneLine(allDone) : view === "list" ? "Yang perlu lo kerjain selalu di atas" : (
          <>
            <span className="max-md:hidden">Dari kiri ke kanan, makin dekat ke offer. Geser kartu buat ganti tahap</span>
            <span className="md:hidden">Yang perlu lo kerjain di atas</span>
          </>
        )}
        actions={
          <>
            {ready.length > 0 && <Link href="/lamaran/kirim" className={`btn btn-primary order-last max-md:order-first ${view === "board" ? "" : "md:hidden"}`}><Send aria-hidden className="size-3.5" /> {sendable ? `Kirim ${num(filled || sendable)} lamaran` : "Buka antrean"}</Link>}
            <Link href="/lamaran/kabar" className={`btn max-md:w-10 max-md:px-0 ${view === "board" ? "" : "md:hidden"}`}><Mail aria-hidden className="size-3.5 max-md:size-4" /> <span className="max-md:sr-only">Kabar dari email</span></Link>
            <Link href="/jobs/new" className="btn max-md:w-10 max-md:px-0"><Plus aria-hidden className="size-3.5 max-md:size-4" /> <span className="max-md:sr-only">Tambah lamaran</span></Link>
          </>
        }
      />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="max-md:hidden">
          <Tabs
            label="Tampilan"
            items={[
              { href: viewHref("board"), label: "Papan", active: view === "board" },
              { href: viewHref("list"), label: "Daftar", active: view === "list" },
              { href: viewHref("done"), label: "Selesai", count: allDone.length, active: view === "done" },
            ]}
          />
        </div>
        <div className="md:hidden">
          <Tabs
            label="Saring lamaran"
            items={[
              { href: url({ view: null, show: null }), label: "Semua", active: view !== "done" && !show },
              ...COLUMNS.filter((c) => c.key !== "offers" || inColumn("offers").length > 0).map((c) => ({ href: url({ view: "list", show: c.key }), label: c.short, count: inColumn(c.key).length, active: show === c.key })),
            ]}
          />
        </div>
        <Form action="/lamaran" role="search" className="relative w-full md:w-[260px]">
          {view !== "board" && <input type="hidden" name="view" value={view} />}
          {show && <input type="hidden" name="show" value={show} />}
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input key={q} type="search" name="q" defaultValue={q} aria-label="Cari lamaran" placeholder="Cari lamaran" className="input pl-9" />
        </Form>
      </div>

      {(q || show) && view !== "done" && (
        <p className="mb-4 flex flex-wrap items-center gap-2 text-[14px]" role="status">
          <span className="text-muted-foreground">{num(listed.length)} lamaran{show ? `, cuma ${COLUMNS.find((c) => c.key === show)!.label.toLowerCase()}` : ""}{q ? `, dicari "${q}"` : ""}</span>
          <Link href={url({ q: null, show: null })} className="link inline-flex items-center gap-1 max-md:min-h-10"><X aria-hidden className="size-3.5" /> Tampilin semua</Link>
        </p>
      )}

      {view === "done" ? (
        <div className="space-y-6">
          {outcome.length === 0 && nothing}
          {outcome.map((g) => <Group key={g.stage} title={STAGE_LABEL[g.stage]} jobs={g.jobs} done {...list} />)}
        </div>
      ) : (
        <>
          {view === "board" && (
            <div className="max-md:hidden">
              {open.length === 0 && q ? nothing : <Board cards={boardCards(open, runs)} searching={!!q} />}
            </div>
          )}
          <div className={`space-y-6 ${view === "board" ? "md:hidden" : ""}`}>
            {!mine.length && !waiting.length && nothing}
            {mine.length > 0 && <Group title="Perlu lo kerjain" jobs={mine} {...list} />}
            {waiting.length > 0 && <Group title="Tinggal nunggu" jobs={waiting} {...list} />}
            {allDone.length > 0 && <Link href={viewHref("done")} className="btn btn-lg w-full md:hidden">Lihat {num(allDone.length)} yang sudah selesai</Link>}
          </div>
        </>
      )}
    </>
  );
}

function doneLine(jobs: JobRow[]): string {
  const n = (s: Stage) => jobs.filter((j) => j.stage === s).length;
  const keep = "Tetap disimpan biar lo nggak lamar dua kali";
  if (!jobs.length) return "Belum ada yang selesai";
  if (n("rejected") === jobs.length) return `Semuanya ditolak. ${keep}`;
  return `${DONE_STAGES.filter((s) => n(s) > 0).map((s) => `${num(n(s))} ${STAGE_LABEL[s].toLowerCase()}`).join(", ")}. ${keep}`;
}

function boardCards(jobs: JobRow[], runs: Map<number, ApplyRun>): BoardCard[] {
  return COLUMNS.flatMap((column) => {
    const rows = jobs.filter((j) => columnOf(j.stage) === column.key);
    rows.sort((a, b) => (column.key === "waiting" ? sortWaiting(a, b) : Number(waitingOn(b) === "me") - Number(waitingOn(a) === "me") || sortMine(a, b, runs)));
    return rows.map((job) => {
      const step = nextStep(job, runs.get(job.id));
      // Waiting for a first reply: the date it went out says more than "nunggu kabar".
      const quiet = job.stage === "applied" && !step.urgent && !job.todo;
      return { id: job.id, title: job.title, company: job.company, score: job.score, logo: job.company_logo, stage: job.stage, urgent: step.urgent, ...(quiet ? { line: sentOn(job), when: null } : { line: step.text, when: stepWhen(step) }) };
    });
  });
}

function Group({ title, jobs, runs, done, sort, href }: { title: string; jobs: JobRow[]; runs: Map<number, ApplyRun>; done?: boolean; sort: { key: SortKey; dir: SortDir } | null; href: (key: string, dir: SortDir) => string }) {
  const header = (label: string, col: SortKey, className: string) => <SortHeader label={label} col={col} active={sort?.key === col} dir={sort?.dir ?? FIRST_DIR[col]} firstDir={FIRST_DIR[col]} href={href} className={className} />;
  return (
    <section className="card overflow-hidden">
      <div className="px-5 pt-4 pb-1.5 max-md:pb-3"><SectionHead title={title} count={jobs.length} /></div>

      {/* Phone: company, what is next, arrow. */}
      <ul className="md:hidden">
        {jobs.map((job) => {
          const step = nextStep(job, runs.get(job.id));
          return (
            <li key={job.id} className="border-t border-border">
              <Link href={jobHref(job)} className="flex min-h-16 items-center gap-3 px-4 py-3 active:bg-hover">
                <CompanyLogo src={job.company_logo} name={job.company} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] leading-[21px] font-semibold">{job.company}</span>
                  <span className={`block truncate text-[14px] leading-5 ${step.urgent && !done ? "text-destructive" : "text-muted-foreground"}`}>
                    {done ? job.title : job.stage === "applied" && !step.urgent && !job.todo ? sentOn(job) : <StepLine text={step.text} when={stepWhen(step)} />}
                  </span>
                </span>
                <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          );
        })}
      </ul>

      <table className="table table-fixed max-md:hidden">
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr>
            {header("Lamaran", "title", "w-[31%]")}
            {header(done ? "Hasil" : "Tahap", "status", "w-[172px]")}
            {header("Dikirim", "applied", "w-[116px]")}
            {done ? <th>Catatan</th> : header("Langkah berikutnya", "next", "")}
            <th className="w-[66px]">CV</th>
            <th className="w-14"><span className="sr-only">Buka</span></th>
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => {
            const step = nextStep(job, runs.get(job.id));
            return (
              <tr key={job.id}>
                <td>
                  <div className="flex items-center gap-3">
                    <CompanyLogo src={job.company_logo} name={job.company} size={36} />
                    <div className="min-w-0">
                      <Link href={jobHref(job)} className="title-link block truncate text-[15px] leading-[21px]">{job.company}</Link>
                      <div className="truncate text-[13px] leading-[18px] text-muted-foreground" title={job.title}>{job.title}</div>
                    </div>
                  </div>
                </td>
                <td><ListStage job={{ id: job.id, title: job.title, company: job.company, score: job.score }} stage={job.stage} /></td>
                <td className="text-[#45413f]">{job.applied_at ? fmtDate(job.applied_at) : job.stage === "ready" ? "Belum" : <span className="text-muted-foreground">Nggak dicatat</span>}</td>
                <td>
                  {done ? <Link href={`/jobs/${job.id}`} className="text-[#45413f] hover:underline" aria-label={`Lihat catatan ${job.title} di ${job.company}`}>Lihat catatan</Link> : (
                    <span className={step.urgent ? "font-medium text-destructive" : "text-[#45413f]"}><StepLine text={step.text} when={stepWhen(step)} /></span>
                  )}
                </td>
                <td>
                  {job.cv_doc_url && (
                    <a href={job.cv_doc_url} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1" title={job.cv_doc_label ?? undefined} aria-label={`Buka CV yang dikirim ke ${job.company} (tab baru)`}>
                      <FileText aria-hidden className="size-3.5" /> CV
                    </a>
                  )}
                </td>
                <td className="text-right">
                  <Link href={jobHref(job)} aria-label={`Buka ${job.title} di ${job.company}`} className="inline-flex size-8 items-center justify-center rounded-full hover:bg-active"><ChevronRight aria-hidden className="size-4" /></Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

const sentOn = (job: JobRow) => (job.applied_at ? `Dikirim ${fmtDate(job.applied_at)}` : "Tanggal kirim nggak dicatat");
const jobHref = (job: JobRow) => (job.stage === "ready" ? `/lamaran/kirim?job=${job.id}` : `/jobs/${job.id}`);
