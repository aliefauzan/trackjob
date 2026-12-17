import Link from "next/link";
import { ExternalLink, Search } from "lucide-react";
import { TaskButton } from "@/components/client";
import { CompanyLogo, DUE_TONE, due, fmtDate, daysSince, PageHeader, Panel, StageBadge } from "@/components/ui";
import * as repo from "@/lib/repo";
import { bestMatches } from "@/lib/best-matches";
import { getConfig } from "@/lib/settings";
import { setupSteps } from "@/lib/onboarding";
import { loginsNeeded } from "@/lib/session-status";
import { ACTIVE_STAGES, INTERVIEW_STAGES, type JobRow } from "@/lib/types";
import { plural } from "@/lib/plural";

export const metadata = { title: "Today" };

type Todo = { job: JobRow; task: string; when: ReturnType<typeof due>; sortKey: number; href: string };

export default async function Today() {
  const auto = await getConfig("automation");
  const [counts, jobs, gaps] = await Promise.all([
    repo.stageCounts(),
    repo.listJobs({ stages: [...ACTIVE_STAGES, "ready", "accepted", "rejected"], sort: "recent", limit: 1000 }),
    repo.skillGaps(auto.shortlistMinScore - 10, 6),
  ]);

  // ---- Up next: everything that needs you, soonest first -------------------
  const todos: Todo[] = [];
  const FAR = Number.MAX_SAFE_INTEGER;
  for (const job of jobs) {
    if (!ACTIVE_STAGES.includes(job.stage) && job.stage !== "ready") continue;
    if (job.interview_at && (daysSince(job.interview_at) ?? 99) < 1) {
      todos.push({ job, task: `${job.stage === "interview_hr" ? "HR interview" : job.stage === "interview_final" ? "Final interview" : "Interview"}`, when: due(job.interview_at), sortKey: new Date(job.interview_at).getTime(), href: `/jobs/${job.id}?tab=prep` });
    }
    if (job.next_action_at) {
      todos.push({ job, task: job.next_action_note?.split(". ")[0] ?? "Next step", when: due(job.next_action_at), sortKey: new Date(job.next_action_at).getTime(), href: `/jobs/${job.id}` });
    } else if (job.stage === "applied") {
      // Same clock as Track: days since you applied.
      const idle = daysSince(job.applied_at ?? job.stage_updated_at) ?? 0;
      if (idle >= auto.followUpAfterDays) {
        todos.push({ job, task: `No reply for ${plural(idle, "day")}. Send a follow-up`, when: null, sortKey: FAR - 1, href: `/jobs/${job.id}?tab=messages` });
      }
    } else if (job.stage === "ready") {
      todos.push({ job, task: "Send this application", when: null, sortKey: FAR, href: "/queue" });
    }
  }
  todos.sort((a, b) => a.sortKey - b.sortKey);

  const recent = jobs
    .filter((j) => j.applied_at)
    .sort((a, b) => new Date(b.applied_at!).getTime() - new Date(a.applied_at!).getTime())
    .slice(0, 6);

  const matchCount = (await bestMatches()).jobs.length;
  const inProgress = INTERVIEW_STAGES.reduce((n, s) => n + counts[s], 0);
  const flow = [
    { label: "Matches to review", value: matchCount, href: "/jobs?tab=matches", dot: "bg-muted-foreground" },
    { label: "Not sent yet", value: counts.ready, href: "/queue", dot: "bg-violet-500" },
    { label: "Waiting for reply", value: counts.applied, href: "/tracker?show=waiting", dot: "bg-primary" },
    { label: "In progress", value: inProgress, href: "/tracker?show=active", dot: "bg-warning" },
    { label: "Offers", value: counts.offer + counts.accepted, href: "/tracker?show=offers", dot: "bg-success" },
  ];

  const setup = await setupSteps();
  const required = setup.filter((s) => !s.optional);
  // Optional steps show only once the required ones are done, so a new user sees the short list first.
  const setupLeft = required.some((s) => !s.done) ? required.filter((s) => !s.done) : setup.filter((s) => !s.done);
  const logins = loginsNeeded();
  const sent = jobs.filter((j) => j.applied_at);
  const funnel = {
    applied: sent.length,
    responded: sent.filter((j) => j.stage !== "applied").length,
    interview: sent.filter((j) => ["interview_hr", "interview_user", "interview_final", "offer", "accepted"].includes(j.stage)).length,
    offer: sent.filter((j) => ["offer", "accepted"].includes(j.stage)).length,
  };
  const responseRate = funnel.applied ? Math.round((funnel.responded / funnel.applied) * 100) : null;
  const today = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  return (
    <>
      <PageHeader
        title="Today"
        subtitle="What needs you now, in the order of your job search: find, apply, track."
        note={today}
        actions={
          <TaskButton type="pipeline" className="btn btn-primary">
            <Search className="size-3.5" /> Find new jobs
          </TaskButton>
        }
      />

      {logins.length > 0 && (
        <Link href="/settings#accounts" className="card mb-4 block border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="font-medium">The last search needed your {logins.map((l) => (l === "linkedin" ? "LinkedIn" : "Threads")).join(" and ")} login.</span>{" "}
          The site blocked the search without one, so some jobs were missed. Sign in once in Settings → Job sources → Accounts.
        </Link>
      )}

      <section aria-label="Your job search at a glance" className="mb-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {flow.map((f) => (
          <Link key={f.label} href={f.href} className="card block px-4 py-4 transition-shadow hover:shadow-[0_0_0_1px_rgb(0_0_0/0.14)]">
            <div className="flex items-center gap-1.5 text-[13px]">
              <span aria-hidden className={`dot ${f.dot}`} />
              {f.label}
            </div>
            <div className="mt-1.5 font-mono text-[28px] leading-8 tabular-nums">{f.value}</div>
          </Link>
        ))}
      </section>

      <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-8">
          <Panel title="Up next" count={todos.length} hint="Deadlines, interviews and follow-ups, soonest first.">
            {todos.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-muted-foreground">Nothing due. Review new matches in <Link href="/jobs" className="link">Find jobs</Link>.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table stack-table min-w-[40rem]">
                  <caption className="sr-only">Up next</caption>
                  <thead>
                    <tr><th>Task</th><th>Company</th><th>Due</th><th /></tr>
                  </thead>
                  <tbody>
                    {todos.slice(0, 10).map(({ job, task, when, href }, i) => (
                      <tr key={`${job.id}-${i}`}>
                        <td className="max-w-[22rem] max-[1099px]:max-w-none">
                          <Link href={href} className="title-link line-clamp-2" title={task}>{task}</Link>
                          <div className="line-clamp-1 text-[12.5px] text-muted-foreground">{job.title}</div>
                        </td>
                        <td data-label="Company">
                          <div className="flex items-center gap-2">
                            <CompanyLogo src={job.company_logo} name={job.company} size={24} />
                            <span className="line-clamp-1" title={job.company}>{job.company}</span>
                          </div>
                        </td>
                        <td data-label="Due" className="whitespace-nowrap">
                          {when ? <span className={`font-semibold ${DUE_TONE[when.tone]}`}>{when.text}</span> : <StageBadge stage={job.stage} />}
                        </td>
                        <td data-label="Posting" className="text-right max-[1099px]:text-left">
                          {job.url ? <a href={job.url} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1 whitespace-nowrap max-md:min-h-10">Open <ExternalLink className="size-3" /></a> : <span className="text-muted-foreground">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {todos.length > 10 && (
                  <div className="border-t px-5 py-3 text-[13px] text-muted-foreground">
                    Showing the 10 most urgent of {todos.length}.{" "}
                    <Link href="/tracker" className="link">See all in Track</Link>
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel title="Recently applied" action={<Link href="/tracker" className="text-[13px] text-foreground hover:underline">View all</Link>}>
            {recent.length === 0 ? (
              <div className="px-5 py-8 text-center text-sm text-muted-foreground">Applications you send show up here.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="table stack-table min-w-[40rem]">
                  <caption className="sr-only">Recently applied</caption>
                  <thead>
                    <tr><th>Role</th><th>Status</th><th>Salary</th><th>Applied</th></tr>
                  </thead>
                  <tbody>
                    {recent.map((job) => (
                      <tr key={job.id}>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <CompanyLogo src={job.company_logo} name={job.company} size={28} />
                            <div className="min-w-0">
                              <Link href={`/jobs/${job.id}`} className="title-link line-clamp-1">{job.title}</Link>
                              <div className="line-clamp-1 text-[12.5px] text-muted-foreground">{job.company}</div>
                            </div>
                          </div>
                        </td>
                        <td data-label="Status"><StageBadge stage={job.stage} /></td>
                        <td data-label="Salary" className="max-w-[10rem] text-foreground"><span className="line-clamp-1">{job.salary ?? "—"}</span></td>
                        <td data-label="Applied" className="whitespace-nowrap text-muted-foreground">{fmtDate(job.applied_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <aside className="min-w-0 space-y-8">
          <Panel title="Results so far">
            <dl className="divide-y divide-border">
              {[
                ["Applications sent", funnel.applied],
                ["Got a response", funnel.responded],
                ["Reached interview", funnel.interview],
                ["Offers", funnel.offer],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between px-4 py-2.5 sm:px-5">
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="font-mono tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="border-t border-border px-4 py-2.5 text-[12.5px] text-muted-foreground sm:px-5">
              {responseRate == null ? "Response rate appears after your first application." : `${responseRate}% response rate`}
            </div>
          </Panel>

          {gaps.length > 0 && (
            <Panel title="Skills to learn" hint="Asked for often, missing from your CV.">
              <div className="flex flex-wrap gap-1.5 p-4">
                {gaps.map((g) => (
                  <span key={g.skill} className="badge max-w-full bg-muted text-foreground" title={`${g.skill}: asked for in ${g.count} rated job${g.count === 1 ? "" : "s"}`}>
                    <span className="truncate">{g.skill}</span> <span className="text-muted-foreground tabular-nums" aria-label={`in ${plural(g.count, "job")}`}>{g.count}</span>
                  </span>
                ))}
              </div>
            </Panel>
          )}

          {setupLeft.length > 0 && (
            <Panel title="Finish setup" hint={`${setup.filter((x) => x.done).length} of ${setup.length} done. Improves match scores.`}>
              <ul className="divide-y divide-border">
                {setupLeft.map((s) => (
                  <li key={s.label}>
                    <Link href={s.href} className="row-link flex items-center gap-3 px-4 py-2.5 sm:px-5">
                      <span aria-hidden className="size-3.5 shrink-0 rounded-full border-[1.5px] border-border" />
                      <span className="link flex-1">{s.label}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Link href="/activity" className="link block text-[13px]">View activity log</Link>
        </aside>
      </div>
    </>
  );
}
