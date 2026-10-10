import Link from "next/link";
import { Plus, RefreshCw, Sparkles, Star, Wand2, X } from "lucide-react";
import { ActionButton, TaskButton } from "@/components/client";
import { CompanyLogo, Empty, PageHeader, ScoreBadge, StageBadge, timeAgo } from "@/components/ui";
import { setJobStage, toggleStar } from "@/app/actions";
import * as repo from "@/lib/repo";
import { BOARD_LABEL, type RemoteBoard } from "@/lib/config";
import { getConfig } from "@/lib/settings";
import type { Stage } from "@/lib/types";

const TABS: { key: string; label: string; stages?: Stage[] }[] = [
  { key: "matches", label: "Matches", stages: ["shortlisted"] },
  { key: "new", label: "New", stages: ["new"] },
  { key: "ready", label: "Ready", stages: ["ready"] },
  { key: "skipped", label: "Skipped", stages: ["skipped"] },
  { key: "all", label: "All" },
];

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab) ?? TABS[0];
  const q = typeof sp.q === "string" ? sp.q : "";
  const sort = (typeof sp.sort === "string" ? sp.sort : "score") as "score" | "recent" | "posted";
  const [jobs, counts, unscoredJobs, auto] = await Promise.all([
    repo.listJobs({ stages: tab.stages, q: q || undefined, sort }),
    repo.stageCounts(),
    repo.listJobs({ stages: ["new"], unscoredOnly: true, limit: 1000 }),
    getConfig("automation"),
  ]);
  const unscored = unscoredJobs.length;

  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ tab: tab.key, ...(q ? { q } : {}), sort, ...patch });
    return `/jobs?${p}`;
  };

  return (
    <>
      <PageHeader
        title="Discover"
        subtitle="Jobs from LinkedIn and remote boards, filtered by your rules and ranked against your evidence."
        actions={
          <>
            <Link href="/jobs/new" className="btn">
              <Plus className="size-3.5" /> Add manually
            </Link>
            {unscored > 0 && (
              <TaskButton type="score" className="btn">
                <Wand2 className="size-3.5" /> Score {unscored} unscored
              </TaskButton>
            )}
            <TaskButton type="scrape" className="btn btn-primary">
              <RefreshCw className="size-3.5" /> Scrape now
            </TaskButton>
          </>
        }
      />

      <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-black/[0.065] bg-white/80 p-2.5 shadow-[0_8px_30px_rgba(23,32,29,0.03)] lg:flex-row lg:items-center lg:justify-between">
        <div className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-zinc-100/80 p-1">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={href({ tab: t.key })}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-[13px] transition ${t.key === tab.key ? "bg-white font-medium text-zinc-950 shadow-sm" : "text-zinc-500 hover:bg-white/50 hover:text-zinc-900"}`}
            >
              {t.label}
              {t.stages?.length === 1 && <span className="ml-1.5 text-xs text-zinc-400 tabular-nums">{counts[t.stages[0]]}</span>}
            </Link>
          ))}
        </div>
        <form className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2" action="/jobs">
          <input type="hidden" name="tab" value={tab.key} />
          <input name="q" defaultValue={q} placeholder="Search jobs" aria-label="Search title, company, or location" className="input min-w-0 lg:w-64" />
          <select name="sort" defaultValue={sort} className="input w-auto">
            <option value="score">Best match</option>
            <option value="posted">Newest posted</option>
            <option value="recent">Recently found</option>
          </select>
          <button className="btn">Filter</button>
        </form>
      </div>

      {jobs.length === 0 ? (
        <Empty>
          {tab.key === "matches"
            ? `No jobs scored ≥ ${auto.shortlistMinScore} yet. Scrape, then score — or lower the threshold in Settings.`
            : "Nothing here."}
        </Empty>
      ) : (
        <div className="card divide-y divide-black/[0.055] overflow-hidden">
          {jobs.map((j) => {
            const match = repo.getMatch(j);
            return (
              <article key={j.id} className="group flex flex-wrap items-start gap-3 px-4 py-4 transition hover:bg-white sm:flex-nowrap sm:px-5">
                <CompanyLogo src={j.company_logo} name={j.company} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/jobs/${j.id}`} className="font-semibold tracking-[-0.01em] text-zinc-900 hover:text-emerald-800">
                      {j.title}
                    </Link>
                    {j.apply_type === "easy_apply" && <span className="badge bg-blue-50 text-blue-700">Easy Apply</span>}
                    {j.source !== "linkedin" && j.source !== "manual" && <span className="badge bg-violet-50 text-violet-700">{BOARD_LABEL[j.source as RemoteBoard] ?? j.source}</span>}
                    {tab.key === "all" && <StageBadge stage={j.stage} />}
                  </div>
                  <div className="mt-0.5 text-sm text-zinc-600">
                    {j.company} · {j.location ?? "—"}
                    {j.seniority && <> · {j.seniority}</>}
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-400">
                    posted {timeAgo(j.posted_at)} · {j.applicants ?? "applicants n/a"}
                    {j.filter_reason && <span className="text-zinc-500"> · skipped: {j.filter_reason}</span>}
                  </div>
                  {match && (
                    <div className="mt-2 text-xs leading-5 text-zinc-600">
                      <span className="line-clamp-2 max-w-5xl">{match.summary}</span>
                      {match.missingSkills.length > 0 && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {match.missingSkills.slice(0, 5).map((s) => (
                            <span key={s} className="badge max-w-full whitespace-normal break-words bg-rose-50 font-normal text-rose-700 ring-1 ring-rose-600/8">
                              {s}
                            </span>
                          ))}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <div className="ml-[3.25rem] flex w-[calc(100%-3.25rem)] shrink-0 items-center justify-between gap-2 sm:ml-0 sm:w-auto sm:flex-col sm:items-end">
                  <ScoreBadge score={j.score} />
                  <div className="flex items-center gap-1">
                    <ActionButton action={toggleStar.bind(null, j.id)} className="btn btn-ghost btn-sm">
                      <Star className={`size-3.5 ${j.starred ? "fill-amber-400 text-amber-500" : ""}`} />
                    </ActionButton>
                    {j.stage !== "skipped" ? (
                      <ActionButton action={setJobStage.bind(null, j.id, "skipped", "Skipped manually")} className="btn btn-ghost btn-sm">
                        <X className="size-3.5" /> Skip
                      </ActionButton>
                    ) : (
                      <ActionButton action={setJobStage.bind(null, j.id, "new", "Restored")} className="btn btn-ghost btn-sm">
                        Restore
                      </ActionButton>
                    )}
                    {["new", "shortlisted"].includes(j.stage) && (
                      <TaskButton type="tailor" payload={{ jobId: j.id }} className="btn btn-sm">
                        <Sparkles className="size-3" /> Tailor
                      </TaskButton>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}
