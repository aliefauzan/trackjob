import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { Board } from "./board";
import { StatusSelect } from "@/components/client";
import { CompanyLogo, daysSince, DUE_TONE, due, fmtDate, PageHeader, Panel, SortBar, SortHeader, ThenBar, STAGE_DOT } from "@/components/ui";
import { FIRST_DIR, readSort, SORT_KEYS, sortJobs, type SortDir, type SortKey } from "@/lib/job-sort";
import * as repo from "@/lib/repo";
import { getConfig } from "@/lib/settings";
import { TRACKER_STAGES, type JobRow, type Stage } from "@/lib/types";
import { plural } from "@/lib/plural";

export const metadata = { title: "Track" };

// Applications grouped by what they need from you, most important first.
const GROUPS: { key: string; title: string; hint: string; stages: Stage[] }[] = [
  { key: "offers", title: "Offers", hint: "Decide and reply.", stages: ["offer", "accepted"] },
  { key: "active", title: "In progress", hint: "Assessments and interviews. Watch the deadlines.", stages: ["screening", "assessment", "interview_hr", "interview_user", "interview_final"] },
  { key: "waiting", title: "Waiting for reply", hint: "Sent. Follow up if there is no reply after a week.", stages: ["applied"] },
  { key: "ready", title: "Not sent yet", hint: "CV is ready. Finish the form and submit.", stages: ["ready"] },
  { key: "closed", title: "Closed", hint: "Rejected, withdrawn, or skipped after you sent it.", stages: ["rejected", "withdrawn", "skipped"] },
];

const STATUS_OPTIONS: Stage[] = ["ready", "applied", "screening", "assessment", "interview_hr", "interview_user", "interview_final", "offer", "accepted", "rejected", "withdrawn", "skipped"];

export default async function TrackerPage({ searchParams }: PageProps<"/tracker">) {
  const sp = await searchParams;
  const view = sp.view === "board" ? "board" : "list";
  const show = typeof sp.show === "string" && GROUPS.some((g) => g.key === sp.show) ? sp.show : "all";
  // Clicked column header sorts every group the same way; default is soonest deadline first.
  const sorted = typeof sp.sort === "string" && (SORT_KEYS as readonly string[]).includes(sp.sort);
  const { key: col, dir, then } = readSort(sp, "next");

  // Skipped jobs you never applied to belong to Find jobs, not here. Load them apart so the
  // thousands of auto-skipped postings can't push real applications past the row limit.
  const [open, skippedSent, automation] = await Promise.all([
    repo.listJobs({ stages: GROUPS.flatMap((g) => g.stages).filter((s) => s !== "skipped"), sort: "recent", limit: 2000 }),
    repo.listJobs({ stages: ["skipped"], appliedOnly: true, sort: "recent", limit: 500 }),
    getConfig("automation"),
  ]);
  const jobs = [...open, ...skippedSent];

  const byGroup = GROUPS.map((g) => ({
    ...g,
    jobs: (() => {
      const rows = jobs.filter((j) => g.stages.includes(j.stage));
      return sorted || then ? sortJobs(rows, col, dir, then) : rows.sort((a, b) => sortKey(a) - sortKey(b));
    })(),
  }));
  const visible = byGroup.filter((g) => (show === "all" ? g.jobs.length > 0 : g.key === show));
  const sentCount = jobs.filter((j) => j.applied_at).length;

  // null in a patch drops that parameter; a second sort on the first sort's column is dropped too.
  const url = (patch: Record<string, string | null>) => {
    const base: Record<string, string> = { ...(show === "all" ? {} : { show }), ...(sorted ? { sort: col, dir } : {}), ...(then ? { then: then.key, thenDir: then.dir } : {}) };
    for (const [k, v] of Object.entries(patch)) if (v == null) delete base[k]; else base[k] = v;
    if (base.then && base.then === (base.sort ?? "next")) {
      delete base.then;
      delete base.thenDir;
    }
    const p = new URLSearchParams(base);
    return p.size ? `/tracker?${p}` : "/tracker";
  };
  const tabHref = (key: string) => url({ show: key === "all" ? null : key });
  const sortHref = (c: string, d: SortDir) => url({ sort: c, dir: d });
  const thenHref = (c: string | null, d: SortDir) => url({ sort: col, dir, then: c, thenDir: c ? d : null });
  const header = (label: string, c: SortKey, className: string) => (
    <SortHeader label={label} col={c} active={sorted && col === c} dir={dir} firstDir={FIRST_DIR[c]} href={sortHref} className={className} />
  );

  return (
    <>
      <PageHeader
        note="Step 3 of 3: deadlines rise to the top."
        title="Track"
        subtitle={`${plural(sentCount, "application")} sent. Change a status when you hear back; deadlines rise to the top.`}
        actions={
          <nav className="segmented" aria-label="Layout">
            <Link href="/tracker" aria-current={view === "list" ? "page" : undefined}>List</Link>
            <Link href="/tracker?view=board" aria-current={view === "board" ? "page" : undefined}>Board</Link>
          </nav>
        }
      />

      {view === "board" ? (
        <BoardView jobs={jobs} followUpDays={automation.followUpAfterDays} />
      ) : (
        <>
          <nav className="tabs mb-6" aria-label="Filter applications">
            <Link href={tabHref("all")} aria-current={show === "all" ? "page" : undefined}>All <span className="text-muted-foreground tabular-nums">{jobs.length}</span></Link>
            {byGroup.map((g) => (
              <Link key={g.key} href={tabHref(g.key)} aria-current={show === g.key ? "page" : undefined}>
                {g.title} <span className="text-muted-foreground tabular-nums">{g.jobs.length}</span>
              </Link>
            ))}
          </nav>

          {visible.length === 0 && (
            <div className="card px-6 py-10 text-center text-sm text-muted-foreground">
              Nothing here yet. Applications appear once you send them from <Link href="/queue" className="link">Apply</Link>.
            </div>
          )}

          <SortBar
            cols={[["Role", "title"], ["Status", "status"], ["Next step", "next"], ["Salary", "salary"], ["Applied", "applied"]]}
            active={sorted ? col : null}
            dir={dir}
            firstDir={FIRST_DIR}
            href={sortHref}
          />
          <ThenBar
            cols={[["Role", "title"], ["Status", "status"], ["Next step", "next"], ["Salary", "salary"], ["Applied", "applied"]]}
            primary={col}
            then={then}
            firstDir={FIRST_DIR}
            href={thenHref}
          />
          <div className="space-y-6">
            {visible.map((g) => (
              <Panel key={g.key} id={`group-${g.key}`} title={g.title} count={g.jobs.length} hint={g.hint}>
                {g.jobs.length === 0 ? (
                  <div className="px-5 py-8 text-center text-sm text-muted-foreground">None.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="table stack-table min-w-[56rem] table-fixed">
                      <caption className="sr-only">{g.title}</caption>
                      <thead>
                        <tr>
                          {header("Role", "title", "w-[30%]")}
                          {header("Status", "status", "w-[18%]")}
                          {header("Next step", "next", "w-[22%]")}
                          {header("Salary", "salary", "w-[14%]")}
                          {header("Applied", "applied", "w-[8%]")}
                          <th className="w-[8%] text-right">Links</th>
                        </tr>
                      </thead>
                      <tbody>
                        {g.jobs.map((job) => (
                          <Row key={job.id} job={job} followUpDays={automation.followUpAfterDays} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/** Soonest deadline first, then most recently applied. */
function sortKey(j: JobRow): number {
  const next = j.next_action_at ?? j.interview_at;
  if (next) return new Date(next).getTime() - 1e13;
  return -new Date(j.applied_at ?? j.stage_updated_at).getTime();
}

function Row({ job, followUpDays }: { job: JobRow; followUpDays: number }) {
  const deadline = due(job.next_action_at ?? job.interview_at);
  const idle = job.stage === "applied" ? daysSince(job.applied_at ?? job.stage_updated_at) : null;
  const needsFollowUp = idle != null && idle >= followUpDays && !deadline;
  const next = deadline
    ? { text: job.next_action_note?.split(". ")[0] ?? (job.interview_at ? "Interview" : "Next step"), when: deadline }
    : needsFollowUp
      ? { text: `No reply for ${plural(idle, "day")}. Follow up`, when: null }
      : job.stage === "ready"
        ? { text: "Submit the application", when: null }
        : job.stage === "applied" && job.applied_at
          ? { text: `Follow up from ${fmtDate(new Date(new Date(job.applied_at).getTime() + followUpDays * 86_400_000).toISOString())}`, when: null, quiet: true }
          : null;

  return (
    <tr>
      <td>
        <div className="flex items-center gap-3">
          <CompanyLogo src={job.company_logo} name={job.company} size={32} />
          <div className="min-w-0">
            <Link href={`/jobs/${job.id}`} className="title-link line-clamp-1">
              {job.title}
            </Link>
            <div className="line-clamp-1 text-[12.5px] text-muted-foreground">
              {job.company}
              {job.location && <> · {job.location}</>}
            </div>
          </div>
        </div>
      </td>
      <td data-label="Status" className="min-w-0">
        <StatusSelect label={`Status for ${job.title} at ${job.company}`} jobId={job.id} stage={job.stage} options={STATUS_OPTIONS} dot={STAGE_DOT[job.stage]} />
      </td>
      <td data-label="Next step">
        {next ? (
          <>
            <div className={`line-clamp-1 ${"quiet" in next ? "text-muted-foreground" : "text-foreground"}`}>{next.text}</div>
            {next.when && <div className={`text-[12.5px] font-semibold ${DUE_TONE[next.when.tone]}`}>{next.when.text}</div>}
          </>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td data-label="Salary" className="text-foreground">
        <span className="line-clamp-2">{job.salary ?? <span className="text-muted-foreground">—</span>}</span>
      </td>
      <td data-label="Applied" className="whitespace-nowrap text-muted-foreground">{job.applied_at ? fmtDate(job.applied_at) : "—"}</td>
      <td data-label="Links" className="text-right max-[1099px]:text-left">
        <div className="inline-flex flex-col items-end gap-0.5 max-[1099px]:flex-row max-[1099px]:gap-4">
          {job.url && (
            <a href={job.url} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1 whitespace-nowrap max-md:min-h-10" aria-label={`Open ${job.company} posting`}>
              Posting <ExternalLink className="size-3" />
            </a>
          )}
          {job.cv_doc_url && (
            <a href={job.cv_doc_url} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1 whitespace-nowrap max-md:min-h-10" aria-label={`Open the CV sent to ${job.company} for ${job.title} in Google Docs`} title={job.cv_doc_label ?? undefined}>
              CV <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      </td>
    </tr>
  );
}

async function BoardView({ jobs, followUpDays }: { jobs: JobRow[]; followUpDays: number }) {
  const cards = await Promise.all(
    jobs
      .filter((j) => TRACKER_STAGES.includes(j.stage) || j.stage === "withdrawn")
      .map(async (j) => ({
        id: j.id,
        title: j.title,
        company: j.company,
        logo: j.company_logo,
        stage: j.stage,
        score: j.score,
        stageUpdatedAt: j.stage_updated_at,
        appliedAt: j.applied_at,
        interviewAt: j.interview_at,
        nextActionAt: j.next_action_at,
        hasPrep: !!(await repo.latestPrep(j.id)),
        cvDocUrl: j.cv_doc_url,
      })),
  );
  return <Board cards={cards} stages={TRACKER_STAGES} followUpDays={followUpDays} />;
}
