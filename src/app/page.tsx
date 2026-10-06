import Link from "next/link";
import { AlertCircle, ArrowRight, CalendarClock, Mail, Play, Sparkles } from "lucide-react";
import { TaskButton } from "@/components/client";
import { Card, CompanyLogo, Empty, fmtDateTime, PageHeader, ScoreBadge, StageBadge, Stat, timeAgo } from "@/components/ui";
import * as repo from "@/lib/repo";
import { getConfig, getProfile } from "@/lib/settings";
import { ACTIVE_STAGES, INTERVIEW_STAGES } from "@/lib/types";

export default function Dashboard() {
  const counts = repo.stageCounts();
  const funnel = repo.funnel();
  const auto = getConfig("automation");
  const profile = getProfile();
  const search = getConfig("search");
  const followUps = repo.followUpsDue(auto.followUpAfterDays);
  const interviews = repo.upcomingInterviews();
  const topMatches = repo.listJobs({ stages: ["shortlisted", "new"], minScore: auto.shortlistMinScore, sort: "score", limit: 6 });
  const gaps = repo.skillGaps(auto.shortlistMinScore - 10, 12);
  const active = ACTIVE_STAGES.reduce((n, s) => n + counts[s], 0);
  const interviewing = INTERVIEW_STAGES.reduce((n, s) => n + counts[s], 0);
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

  const setup = [
    { done: !!profile.cv, label: "Upload your master CV", href: "/profile" },
    { done: !!getConfig("applicant").email, label: "Fill in your applicant details", href: "/profile#applicant" },
    { done: search.queries.some((q) => q.enabled), label: "Set your job search queries & filters", href: "/settings" },
    { done: auto.enabled, label: "Turn on the automatic schedule (optional)", href: "/settings#automation" },
  ];
  const setupLeft = setup.filter((s) => !s.done);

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
        <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
            <AlertCircle className="size-4" /> Finish setup
          </div>
          <ul className="mt-2 space-y-1 text-sm">
            {setup.map((s) => (
              <li key={s.label} className={s.done ? "text-amber-700/60 line-through" : "text-amber-900"}>
                {s.done ? "✓ " : "○ "}
                {s.done ? (
                  s.label
                ) : (
                  <Link href={s.href} className="underline underline-offset-2">
                    {s.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="New matches" value={counts.shortlisted} hint={`${counts.new} unreviewed in total`} href="/jobs" />
        <Stat label="Ready to apply" value={counts.ready} hint="Tailored, waiting for you" href="/queue" />
        <Stat label="Active applications" value={active} hint={`${counts.applied} awaiting response`} href="/tracker" />
        <Stat label="Interviewing" value={interviewing} hint={`${counts.offer} offer(s)`} href="/tracker" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Top matches to review" action={<Link href="/jobs" className="text-xs text-zinc-500 hover:text-zinc-900">All jobs →</Link>}>
            {topMatches.length === 0 ? (
              <Empty>No matches yet. Run the pipeline to scrape and score new jobs.</Empty>
            ) : (
              <ul className="-my-2 divide-y divide-zinc-100">
                {topMatches.map((j) => (
                  <li key={j.id} className="flex items-center gap-3 py-2.5">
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
            <div className="grid grid-cols-4 gap-3 text-center">
              {[
                ["Applied", funnel.applied, ""],
                ["Got a response", funnel.responded, pct(funnel.responded, funnel.applied)],
                ["Interviewed", funnel.interview, pct(funnel.interview, funnel.applied)],
                ["Offers", funnel.offer, pct(funnel.offer, funnel.applied)],
              ].map(([label, n, p]) => (
                <div key={label as string} className="rounded-lg bg-zinc-50 p-3">
                  <div className="text-2xl font-semibold tabular-nums">{n}</div>
                  <div className="text-xs text-zinc-500">{label}</div>
                  {p && <div className="mt-1 text-xs font-medium text-zinc-700">{p}</div>}
                </div>
              ))}
            </div>
          </Card>
        </div>

        <div className="space-y-6">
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

          <Link href="/activity" className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-5 py-3 text-sm text-zinc-600 hover:text-zinc-900">
            Activity log <ArrowRight className="size-4" />
          </Link>
        </div>
      </div>
    </>
  );
}
