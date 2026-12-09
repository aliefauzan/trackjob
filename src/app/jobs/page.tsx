import Link from "next/link";
import { ExternalLink, Plus, RefreshCw, Sparkles, Star, Wand2, X } from "lucide-react";
import { ActionButton, PostedAgo, TaskButton } from "@/components/client";
import { CompanyLogo, Empty, fmtPosted, PageHeader, ScoreBadge, SortBar, ThenBar, SortHeader, StageBadge, timeAgo } from "@/components/ui";
import { FIRST_DIR, readSort, SORT_KEYS, sortJobs, type SortDir, type SortKey } from "@/lib/job-sort";
import { salaryPerMonthUsd } from "@/lib/salary";
import { setJobStage, toggleStar } from "@/app/actions";
import * as repo from "@/lib/repo";
import { sourceLabel } from "@/lib/config";
import { appliedRoleKeys, bestMatches, fitFor, roleKey } from "@/lib/best-matches";
import type { QuickFit } from "@/lib/quick-fit";
import { failureReason, taskFailed } from "@/lib/task-failure";
import type { JobRow, Stage } from "@/lib/types";
import { plural } from "@/lib/plural";

const TABS: { key: string; label: string; stages?: Stage[] }[] = [
  { key: "matches", label: "Best matches" },
  { key: "new", label: "Not reviewed", stages: ["new", "shortlisted"] },
  { key: "ready", label: "CV ready", stages: ["ready"] },
  { key: "skipped", label: "Skipped", stages: ["skipped"] },
  { key: "all", label: "All" },
];

export const metadata = { title: "Find jobs" };

// Each row renders several server-action buttons; 50 rows keeps a page under ~1.5 s even in dev.
const PAGE_SIZE = 50;

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab) ?? TABS[0];
  const q = typeof sp.q === "string" ? sp.q : "";
  // A clicked column header sorts in memory; with none, keep the default order (starred, then best match).
  const sorted = typeof sp.sort === "string" && (SORT_KEYS as readonly string[]).includes(sp.sort);
  const { key: sortKey, dir, then } = readSort(sp, "score");
  const page = Math.max(1, Number.parseInt(String(sp.page ?? "1"), 10) || 1);
  const [listed, matches, allMatches, counts, unscoredJobs, fit, applied, lastRating] = await Promise.all([
    tab.key === "matches" ? Promise.resolve([]) : repo.listJobs({ stages: tab.stages, q: q || undefined, sort: "score", limit: 10_000 }),
    bestMatches(q || undefined),
    bestMatches(),
    repo.stageCounts(),
    repo.listJobs({ stages: ["new"], unscoredOnly: true, limit: 1000 }),
    fitFor(),
    appliedRoleKeys(),
    repo.lastTask("score"),
  ]);
  const ratingFailed =
    lastRating && taskFailed(lastRating) ? failureReason(lastRating.error ?? (await repo.lastScoringError())) : null;
  const unscored = unscoredJobs.length;
  // The rows on screen (search applied), so the count and "AI-rate these N" match what you see.
  const unratedMatches = matches.jobs.filter((j) => j.score == null);
  const matchIds = new Set(matches.jobs.map((j) => j.id));
  // Not reviewed = every undecided job that is not already a best match; best estimate first.
  const ranked = (tab.key === "matches"
    ? matches.jobs
    : listed
        .filter((j) => tab.key !== "new" || !matchIds.has(j.id))
        .map((j) => {
          // Skipped rows never show an estimate; don't spend time computing one.
          if (j.stage === "skipped") return { ...j, fit: { score: 0, matched: [], gaps: [] }, rank: j.score ?? -2 };
          const f = fit(j);
          // A repost of a role you already applied to is not a lead: say so and sink it.
          if (["new", "shortlisted"].includes(j.stage) && applied.has(roleKey(j))) return { ...j, fit: { ...f, matched: [], gaps: ["already applied (repost)"] }, rank: -1 };
          return { ...j, fit: f, rank: j.score ?? f.score };
        })
        .sort((a, b) => (tab.key === "new" ? Number(b.starred) - Number(a.starred) || b.rank - a.rank : 0))
  ) as (JobRow & { fit: QuickFit; rank: number })[];
  const all = sorted || then ? sortJobs(ranked, sortKey, dir, then) : ranked;
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const jobs = all.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const tabCount: Record<string, number> = {
    matches: allMatches.jobs.length,
    new: counts.new + counts.shortlisted - allMatches.jobs.length,
    ready: counts.ready,
    skipped: counts.skipped,
  };

  // null in a patch drops that parameter.
  const href = (patch: Record<string, string | null>) => {
    const base: Record<string, string> = { tab: tab.key, ...(q ? { q } : {}), ...(sorted ? { sort: sortKey, dir } : {}), ...(then ? { then: then.key, thenDir: then.dir } : {}) };
    for (const [k, v] of Object.entries(patch)) if (v == null) delete base[k]; else base[k] = v;
    // A second sort on the same column as the first means nothing.
    if (base.then && base.then === (base.sort ?? "score")) {
      delete base.then;
      delete base.thenDir;
    }
    return `/jobs?${new URLSearchParams(base)}`;
  };
  const thenHref = (col: string | null, d: SortDir) => href({ sort: sortKey, dir, then: col, thenDir: col ? d : null });
  const sortHref = (col: string, d: SortDir) => href({ sort: col, dir: d });
  const header = (label: string, col: SortKey, className: string) => (
    <SortHeader label={label} col={col} active={sorted ? sortKey === col : col === "score"} dir={dir} firstDir={FIRST_DIR[col]} href={sortHref} className={className} />
  );

  return (
    <>
      <PageHeader
        note="Step 1 of 3: Find, then Apply, then Track."
        title="Find jobs"
        subtitle="Jobs from LinkedIn, Indonesian boards, remote boards and social posts, ranked by how well they match your CV. Tailor a CV for the good ones; they move to Apply."
        actions={
          <>
            <Link href="/jobs/new" className="btn">
              <Plus className="size-3.5" /> Add a job
            </Link>
            {unscored > 0 && (
              <TaskButton type="score" className="btn">
                <Wand2 className="size-3.5" /> Rate {unscored} new
              </TaskButton>
            )}
            <TaskButton type="scrape" className="btn btn-primary">
              <RefreshCw className="size-3.5" /> Search now
            </TaskButton>
          </>
        }
      />

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <nav className="tabs" aria-label="Filter jobs">
          {TABS.map((t) => (
            <Link key={t.key} href={href({ tab: t.key })} aria-current={t.key === tab.key ? "page" : undefined}>
              {t.label}
              {t.key in tabCount && <span className="ml-1.5 text-xs text-muted-foreground tabular-nums">{tabCount[t.key]}</span>}
            </Link>
          ))}
        </nav>
        <form className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2" action="/jobs">
          <input type="hidden" name="tab" value={tab.key} />
          {sorted && <input type="hidden" name="sort" value={sortKey} />}
          {sorted && <input type="hidden" name="dir" value={dir} />}
          {then && <input type="hidden" name="then" value={then.key} />}
          {then && <input type="hidden" name="thenDir" value={then.dir} />}
          <input name="q" defaultValue={q} placeholder="Search jobs" aria-label="Search title, company, or location" className="input min-w-0 lg:w-72" />
          <button className="btn">Search</button>
        </form>
      </div>

      {jobs.length === 0 ? (
        <Empty title={q ? `No jobs match “${q}”` : tab.key === "matches" ? "No strong matches yet" : "Nothing here"}>
          {q ? (
            <>
              Nothing in this tab matches your search. <Link href={`/jobs?tab=${tab.key}`} className="link">Clear the search</Link> or try another tab.
            </>
          ) : tab.key === "matches"
            ? `Jobs with an AI rating of ${matches.min}% or more, or an instant estimate of ${matches.estimateMin}% or more, show up here. Run a search, or lower the bar in Settings.`
            : "Try another filter or search."}
        </Empty>
      ) : (
        <>
        {tab.key === "matches" && unratedMatches.length > 0 ? (
          <div role="note" className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900">
            <p className="max-w-3xl">
              {ratingFailed && (
                <span role="alert" className="mb-1 block font-medium text-red-800">
                  The last AI rating failed: {ratingFailed}
                </span>
              )}
              <strong>{unratedMatches.length === all.length ? "No AI ratings yet." : `${unratedMatches.length} not AI-rated yet.`}</strong>{" "}
              ≈ is an instant keyword estimate (title, CV skills, seniority, location, age), used here as a first filter. AI rating checks the real fit, one Claude call per job.
            </p>
            <TaskButton type="score" payload={{ jobIds: unratedMatches.map((j) => j.id) }} className="btn btn-sm">
              <Wand2 className="size-3" /> {ratingFailed ? "Try again" : unratedMatches.length === 1 ? "AI-rate this one" : `AI-rate these ${unratedMatches.length}`}
            </TaskButton>
          </div>
        ) : tab.key !== "skipped" ? (
          <p className="mb-3 text-[13px] text-muted-foreground">
            {tab.key === "matches" ? `${plural(all.length, "job")} with an AI rating of ${matches.min}%+ or an instant estimate of ${matches.estimateMin}%+, best first. ` : tab.key === "new" ? `${plural(all.length, "job")} below the Best matches bar, best first. ` : ""}
            Match: a plain number is the AI rating, ≈ an instant estimate. + tags count for a job, − tags against it.
          </p>
        ) : null}
        <SortBar
          cols={[["Role", "title"], ["Match", "score"], ["Salary", "salary"], ["Source", "source"], ["Posted", "posted"]]}
          active={sorted ? sortKey : "score"}
          dir={dir}
          firstDir={FIRST_DIR}
          href={sortHref}
        />
        <ThenBar
          cols={[["Role", "title"], ["Match", "score"], ["Salary", "salary"], ["Source", "source"], ["Posted", "posted"]]}
          primary={sortKey}
          then={then}
          firstDir={FIRST_DIR}
          href={thenHref}
        />
        <div className="card overflow-x-auto">
          <table className="table stack-table min-w-[60rem] table-fixed">
            <caption className="sr-only">Jobs, {tab.label}</caption>
            <thead>
              <tr>
                {header("Role", "title", "w-[40%]")}
                {header("Match", "score", "w-[8%]")}
                {header("Salary", "salary", "w-[13%]")}
                {header("Source", "source", "w-[10%]")}
                {header("Posted", "posted", "w-[10%]")}
                <th className="w-[19%] text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => {
                const match = repo.getMatch(j);
                return (
                  <tr key={j.id} className="align-top">
                    <td>
                      <div className="flex items-start gap-3">
                        <CompanyLogo src={j.company_logo} name={j.company} size={32} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link href={`/jobs/${j.id}`} className="title-link">{j.title}</Link>
                            {tab.key === "all" && <StageBadge stage={j.stage} />}
                          </div>
                          <div className="line-clamp-1 text-[12.5px] text-muted-foreground" title={`${j.company} · ${j.location ?? ""}`}>
                            {j.company} · {j.location ?? "—"}
                            {j.seniority && <> · {j.seniority}</>}
                          </div>
                          {(match?.summary || j.notes) && <p className="mt-1 line-clamp-2 max-w-xl text-[12.5px] leading-5 text-foreground">{match?.summary ?? j.notes}</p>}
                          {!match && j.stage !== "skipped" && (j.fit.matched.length > 0 || j.fit.gaps.length > 0) && (
                            <FitTags fit={j.fit} />
                          )}
                          {match && match.missingSkills.length > 0 && (
                            <ul aria-label="Skills you lack" className="mt-1 flex flex-wrap gap-1">
                              {match.missingSkills.slice(0, 4).map((sk) => (
                                <li key={sk} className="badge bg-red-50 font-normal text-red-800">
                                  <span aria-hidden>−</span> {sk}
                                </li>
                              ))}
                            </ul>
                          )}
                          {j.filter_reason && j.stage === "skipped" && <div className="mt-1 text-[12px] text-muted-foreground">Skipped: {j.filter_reason}</div>}
                        </div>
                      </div>
                    </td>
                    <td data-label="Match">
                      {j.score != null ? (
                        <ScoreBadge score={j.score} />
                      ) : j.stage === "skipped" || j.rank < 0 ? (
                        <span className="text-muted-foreground" title="Not rated">—</span>
                      ) : (
                        <span className="badge font-normal text-muted-foreground" title="Instant estimate (not an AI rating): title, CV skills in the posting, seniority, location and age">
                          <span className="font-mono tabular-nums">≈{j.fit.score}%</span>
                        </span>
                      )}
                    </td>
                    <td data-label="Salary" className="text-foreground">
                      <span className="line-clamp-2" title={salaryPerMonthUsd(j.salary) ? `≈ USD ${salaryPerMonthUsd(j.salary)!.toLocaleString()}/month (top of range, for sorting)` : undefined}>
                        {j.salary ?? <span className="text-muted-foreground">—</span>}
                      </span>
                    </td>
                    <td data-label="Source">
                      <div className="flex flex-col items-start gap-1">
                        <span className="text-muted-foreground">{sourceLabel(j.source)}</span>
                        {j.apply_type === "easy_apply" && <span className="badge bg-sky-50 text-sky-900">Easy Apply</span>}
                      </div>
                    </td>
                    <td data-label="Posted" className="whitespace-nowrap">
                      {j.posted_at ? (
                        <>
                          <div className="text-foreground" suppressHydrationWarning>{fmtPosted(j.posted_at)}</div>
                          <PostedAgo iso={j.posted_at} className="block text-[12.5px] text-muted-foreground" />
                        </>
                      ) : (
                        <span className="text-muted-foreground" title={`Added ${timeAgo(j.scraped_at)}`}>Unknown</span>
                      )}
                    </td>
                    <td data-actions data-wide>
                      <div className="flex items-center justify-end gap-0.5 whitespace-nowrap">
                        {j.url && <a href={j.url} target="_blank" rel="noreferrer" className="btn btn-ghost btn-sm" aria-label={`Open ${j.title} at ${j.company} (new tab)`} title="Open posting"><ExternalLink className="size-3.5" /></a>}
                        <ActionButton action={toggleStar.bind(null, j.id)} className="btn btn-ghost btn-sm" label={`Star ${j.title} at ${j.company}`} pressed={!!j.starred}>
                          <Star aria-hidden className={`size-3.5 ${j.starred ? "fill-amber-400 text-amber-500" : ""}`} />
                        </ActionButton>
                        {["new", "shortlisted", "ready"].includes(j.stage) ? (
                          <ActionButton action={setJobStage.bind(null, j.id, "skipped", "Skipped manually")} className="btn btn-ghost btn-sm" label={`Skip ${j.title} at ${j.company}`}>
                            <X aria-hidden className="size-3.5" /> Skip
                          </ActionButton>
                        ) : j.stage === "skipped" ? (
                          <ActionButton action={setJobStage.bind(null, j.id, "new", "Restored")} className="btn btn-ghost btn-sm" label={`Restore ${j.title} at ${j.company}`}>
                            Restore
                          </ActionButton>
                        ) : null}
                        {j.stage === "ready" && (
                          <Link href="/queue" className="btn btn-primary btn-sm whitespace-nowrap">Apply</Link>
                        )}
                        {["new", "shortlisted"].includes(j.stage) && (
                          <TaskButton type="tailor" payload={{ jobId: j.id }} className="btn btn-primary btn-sm whitespace-nowrap" label={`Tailor CV for ${j.title} at ${j.company}`}>
                            <Sparkles className="size-3" /> Tailor
                          </TaskButton>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <nav className="mt-3 flex items-center justify-between text-[13px] text-muted-foreground" aria-label="Pages">
            <span>
              Showing {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, all.length)} of {all.length}
            </span>
            <span className="flex gap-2">
              {current > 1 && <Link href={href({ page: String(current - 1) })} className="btn btn-sm">Previous</Link>}
              <span className="self-center tabular-nums">Page {current} of {pages}</span>
              {current < pages && <Link href={href({ page: String(current + 1) })} className="btn btn-sm">Next</Link>}
            </span>
          </nav>
        )}
        </>
      )}
    </>
  );
}

/** Why an estimate is what it is: + for, − against, ? for missing information. Text prefix so meaning is not color-only. */
function FitTags({ fit }: { fit: QuickFit }) {
  const info = (g: string) => /unknown|short description/.test(g);
  return (
    <ul className="mt-1 flex flex-wrap gap-1" aria-label="Why this estimate">
      {fit.matched.slice(0, 5).map((m) => (
        <li key={m} className="badge bg-green-50 font-normal text-green-900">
          <span aria-hidden>+</span> <span className="sr-only">matches: </span>{m}
        </li>
      ))}
      {fit.gaps.slice(0, 3).map((g) =>
        info(g) ? (
          <li key={g} className="badge bg-muted font-normal text-foreground">
            <span aria-hidden>?</span> <span className="sr-only">unknown: </span>{g}
          </li>
        ) : (
          <li key={g} className="badge bg-red-50 font-normal text-red-800">
            <span aria-hidden>−</span> <span className="sr-only">against: </span>{g}
          </li>
        ),
      )}
    </ul>
  );
}
