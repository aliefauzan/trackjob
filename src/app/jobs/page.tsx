import Link from "next/link";
import { Plus, RefreshCw, Sparkles, Star, Wand2, X } from "lucide-react";
import { ActionButton, TaskButton } from "@/components/client";
import { CompanyLogo, Empty, PageHeader, ScoreBadge, StageBadge, timeAgo } from "@/components/ui";
import { setJobStage, toggleStar } from "@/app/actions";
import * as repo from "@/lib/repo";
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
  const jobs = repo.listJobs({ stages: tab.stages, q: q || undefined, sort });
  const counts = repo.stageCounts();
  const unscored = repo.listJobs({ stages: ["new"], unscoredOnly: true, limit: 1000 }).length;
  const auto = getConfig("automation");

  const href = (patch: Record<string, string>) => {
    const p = new URLSearchParams({ tab: tab.key, ...(q ? { q } : {}), sort, ...patch });
    return `/jobs?${p}`;
  };

  return (
    <>
      <PageHeader
        title="Discover"
        subtitle="Jobs scraped from LinkedIn, scored against your CV."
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

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={href({ tab: t.key })}
              className={`rounded-md px-3 py-1 text-sm ${t.key === tab.key ? "bg-white font-medium shadow-xs" : "text-zinc-600 hover:text-zinc-900"}`}
            >
              {t.label}
              {t.stages?.length === 1 && <span className="ml-1.5 text-xs text-zinc-400 tabular-nums">{counts[t.stages[0]]}</span>}
            </Link>
          ))}
        </div>
        <form className="flex items-center gap-2" action="/jobs">
          <input type="hidden" name="tab" value={tab.key} />
          <input name="q" defaultValue={q} placeholder="Search title, company, location" className="input w-64" />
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
        <div className="card divide-y divide-zinc-100">
          {jobs.map((j) => {
            const match = repo.getMatch(j);
            return (
              <div key={j.id} className="flex items-start gap-3 px-4 py-3">
                <CompanyLogo src={j.company_logo} name={j.company} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/jobs/${j.id}`} className="font-medium hover:underline">
                      {j.title}
                    </Link>
                    {j.apply_type === "easy_apply" && <span className="badge bg-blue-50 text-blue-700">Easy Apply</span>}
                    {tab.key === "all" && <StageBadge stage={j.stage} />}
                  </div>
                  <div className="text-sm text-zinc-600">
                    {j.company} · {j.location ?? "—"}
                    {j.seniority && <> · {j.seniority}</>}
                  </div>
                  <div className="mt-0.5 text-xs text-zinc-400">
                    posted {timeAgo(j.posted_at)} · {j.applicants ?? "applicants n/a"}
                    {j.filter_reason && <span className="text-zinc-500"> · skipped: {j.filter_reason}</span>}
                  </div>
                  {match && (
                    <div className="mt-1.5 text-xs text-zinc-600">
                      <span className="line-clamp-2">{match.summary}</span>
                      {match.missingSkills.length > 0 && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {match.missingSkills.slice(0, 5).map((s) => (
                            <span key={s} className="badge bg-red-50 font-normal text-red-700">
                              {s}
                            </span>
                          ))}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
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
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
