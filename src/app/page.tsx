import Link from "next/link";
import { ArrowRight, CalendarClock, CheckCircle2, Mail, Play, Sparkles } from "lucide-react";
import { TaskButton } from "@/components/client";
import { Card, CompanyLogo, Empty, fmtDateTime, PageHeader, ScoreBadge, StageBadge, Stat, timeAgo } from "@/components/ui";
import * as repo from "@/lib/repo";
import { getConfig, getProfile } from "@/lib/settings";
import { ACTIVE_STAGES, INTERVIEW_STAGES } from "@/lib/types";

export default async function Dashboard() {
  const [auto, profile, applicant, search] = await Promise.all([
    getConfig("automation"), getProfile(), getConfig("applicant"), getConfig("search"),
  ]);
  const [counts, funnel, followUps, interviews, topMatches, gaps] = await Promise.all([
    repo.stageCounts(),
    repo.funnel(),
    repo.followUpsDue(auto.followUpAfterDays),
    repo.upcomingInterviews(),
    repo.listJobs({ stages: ["shortlisted", "new"], minScore: auto.shortlistMinScore, sort: "score", limit: 6 }),
    repo.skillGaps(auto.shortlistMinScore - 10, 8),
  ]);
  const active = ACTIVE_STAGES.reduce((n, s) => n + counts[s], 0);
  const interviewing = INTERVIEW_STAGES.reduce((n, s) => n + counts[s], 0);
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

  const setup = [
    { done: !!profile.cv, label: "Upload your master CV", href: "/profile" },
    { done: !!applicant.email, label: "Fill in your applicant details", href: "/profile#applicant" },
    {
      done: !!(applicant.availableFrom || applicant.preferredLocations.length || applicant.willingToRelocate),
      label: "Say where you can work and when you can start (scoring uses it)",
      href: "/profile#applicant",
    },
    { done: search.queries.some((q) => q.enabled), label: "Set your job search queries & filters", href: "/settings" },
    { done: auto.enabled, label: "Turn on the automatic schedule (optional)", href: "/settings?section=automation" },
  ];
  const setupLeft = setup.filter((s) => !s.done);
  const setupDone = setup.length - setupLeft.length;
  const funnelSteps = [
    { label: "Applied", value: funnel.applied, rate: "Starting point" },
    { label: "Response", value: funnel.responded, rate: pct(funnel.responded, funnel.applied) },
    { label: "Interview", value: funnel.interview, rate: pct(funnel.interview, funnel.applied) },
    { label: "Offer", value: funnel.offer, rate: pct(funnel.offer, funnel.applied) },
  ];

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={auto.enabled ? `Auto-pipeline on · ${auto.cron}` : "Auto-pipeline off — run it manually or enable in Settings"}
        actions={
          <TaskButton type="pipeline" className="btn btn-primary">
            <Play className="size-3.5" /> Run pipeline now
          </TaskButton>
        }
      />

      {setupLeft.length > 0 && (
        <section className="mb-7 overflow-hidden rounded-2xl border border-emerald-900/10 bg-[linear-gradient(135deg,rgba(255,255,255,0.96),rgba(233,245,241,0.82))] shadow-[0_16px_44px_rgba(23,32,29,0.045)]">
          <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-100 text-emerald-800"><CheckCircle2 className="size-4" /></span>
                Finish your workspace
              </div>
              <p className="mt-2 text-sm leading-6 text-zinc-600">Complete {setupLeft.length} remaining {setupLeft.length === 1 ? "step" : "steps"} so scoring and applications use accurate information.</p>
              <ul className="mt-3 flex flex-wrap gap-2">
                {setupLeft.map((s) => (
                  <li key={s.label}>
                    <Link href={s.href} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-2 text-xs font-medium text-zinc-700 shadow-[0_1px_2px_rgba(23,32,29,0.08)] ring-1 ring-black/[0.055] transition hover:-translate-y-px hover:text-emerald-800 hover:shadow-sm">
                      <span className="size-1.5 rounded-full bg-emerald-600" /> {s.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div className="w-full shrink-0 sm:w-44">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-medium text-zinc-500">Setup progress</span>
                <span className="font-mono text-xs text-zinc-600">{setupDone}/{setup.length}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-emerald-950/8">
                <div className="h-full rounded-full bg-emerald-700 transition-all" style={{ width: `${(setupDone / setup.length) * 100}%` }} />
              </div>
            </div>
          </div>
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Stat label="New matches" value={counts.shortlisted} hint={`${counts.new} unreviewed in total`} href="/jobs" />
        <Stat label="Ready to apply" value={counts.ready} hint="Tailored, waiting for you" href="/queue" />
        <Stat label="Active applications" value={active} hint={`${counts.applied} awaiting response`} href="/tracker" />
        <Stat label="Interviewing" value={interviewing} hint={`${counts.offer} offer(s)`} href="/tracker" />
      </div>

      <div className="mt-7 grid gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          <Card title="Top matches to review" action={<Link href="/jobs" className="text-xs text-zinc-500 hover:text-zinc-900">All jobs →</Link>}>
            {topMatches.length === 0 ? (
              <Empty>No matches yet. Run the pipeline to scrape and score new jobs.</Empty>
            ) : (
              <ul className="-my-2 divide-y divide-zinc-100">
                {topMatches.map((j) => (
                  <li key={j.id} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-3 transition hover:bg-zinc-50/90">
                    <CompanyLogo src={j.company_logo} name={j.company} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/jobs/${j.id}`} className="block truncate text-sm font-medium hover:underline">
                        {j.title}
                      </Link>
                      <div className="truncate text-xs text-zinc-500">
                        {j.company} · {j.location} · posted {timeAgo(j.posted_at)}
                      </div>
                    </div>
                    <ScoreBadge score={j.score} />
                    <TaskButton type="tailor" payload={{ jobId: j.id }} className="btn btn-sm">
                      <Sparkles className="size-3" /> Tailor
                    </TaskButton>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Funnel">
            <ol className="relative grid grid-cols-4 gap-2 before:absolute before:top-4 before:right-[11%] before:left-[11%] before:h-px before:bg-zinc-200">
              {funnelSteps.map((step, index) => (
                <li key={step.label} className="relative text-center">
                  <div className={`relative z-10 mx-auto flex size-8 items-center justify-center rounded-full border text-xs font-semibold tabular-nums ${index === 0 ? "border-emerald-700 bg-emerald-700 text-white" : "border-zinc-200 bg-white text-zinc-700"}`}>{step.value}</div>
                  <div className="mt-2 text-xs font-medium text-zinc-800">{step.label}</div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">{step.rate}</div>
                </li>
              ))}
            </ol>
          </Card>
        </div>

        <div className="min-w-0 space-y-6">
          <Card title={<span className="flex items-center gap-1.5"><CalendarClock className="size-4" /> Upcoming interviews</span>}>
            {interviews.length === 0 ? (
              <p className="muted">Nothing scheduled. Set an interview date on a job to see it here.</p>
            ) : (
              <ul className="space-y-3">
                {interviews.map((j) => (
                  <li key={j.id}>
                    <Link href={`/jobs/${j.id}?tab=prep`} className="text-sm font-medium hover:underline">
                      {j.company}
                    </Link>
                    <div className="flex items-center gap-2 text-xs text-zinc-500">
                      {fmtDateTime(j.interview_at)} <StageBadge stage={j.stage} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title={<span className="flex items-center gap-1.5"><Mail className="size-4" /> Follow-ups due</span>}>
            {followUps.length === 0 ? (
              <p className="muted">All caught up.</p>
            ) : (
              <ul className="space-y-3">
                {followUps.slice(0, 6).map((j) => (
                  <li key={j.id} className="text-sm">
                    <Link href={`/jobs/${j.id}?tab=messages`} className="font-medium hover:underline">
                      {j.company} — {j.title}
                    </Link>
                    <div className="text-xs text-zinc-500">
                      {j.next_action_note ?? `No update since ${timeAgo(j.stage_updated_at)}`}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Skill gaps across your matches">
            {gaps.length === 0 ? (
              <p className="muted">Appears once jobs are scored.</p>
            ) : (
              <>
                <p className="mb-3 text-xs text-zinc-500">Most-requested skills missing from your CV. Learning the top few unlocks the most jobs.</p>
                <ul className="space-y-1.5">
                  {gaps.map((g) => (
                    <li key={g.skill} className="flex items-center gap-2 text-sm">
                      <span className="flex-1 truncate">{g.skill}</span>
                      <span className="h-1.5 rounded-full bg-zinc-800" style={{ width: `${Math.max(8, (g.count / gaps[0].count) * 80)}px` }} />
                      <span className="w-6 text-right text-xs tabular-nums text-zinc-500">{g.count}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>

          <Link href="/activity" className="group flex items-center justify-between rounded-2xl border border-black/[0.07] bg-white/75 px-5 py-4 text-sm font-medium text-zinc-600 shadow-[0_8px_24px_rgba(23,32,29,0.025)] transition hover:-translate-y-px hover:bg-white hover:text-zinc-950 hover:shadow-sm">
            Activity log <ArrowRight className="size-4" />
          </Link>
        </div>
      </div>
    </>
  );
}
