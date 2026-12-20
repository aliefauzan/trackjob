"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { cancelTask, runTask, setJobStage } from "@/app/actions";
import { STAGE_LABEL, STAGES, type Stage, type TaskRow, type TaskType } from "@/lib/types";
import { ageLabel, toDate } from "./ui";
import { finishClock, formatDuration, STUCK_QUEUE_MS, taskProgress } from "@/lib/task-progress";

// ---------------------------------------------------------------------------
// Sidebar nav link with active state
// ---------------------------------------------------------------------------

export function NavLink({ href, children, count, variant = "side", live = false }: { href: string; children: ReactNode; count?: number; variant?: "side" | "menu" | "tab"; live?: boolean }) {
  const path = usePathname();
  // Job detail pages (/jobs/123) can belong to any step, so "/jobs" only matches its own list.
  const active = href === "/" ? path === "/" : href === "/jobs" ? path === "/jobs" || path === "/jobs/new" : path === href || path.startsWith(`${href}/`);
  const classes = {
    side: `flex h-8 items-center gap-2 rounded-lg px-2 text-[14px] transition-colors ${active ? "bg-nav-active font-semibold text-foreground" : "text-foreground/80 hover:bg-hover hover:text-foreground"}`,
    menu: `flex items-center gap-2 rounded-md px-2 py-1.5 text-[14px] transition-colors ${active ? "bg-nav-active font-semibold" : "text-foreground hover:bg-hover"}`,
    tab: `relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-md py-1 text-[11px] font-medium ${active ? "text-foreground" : "text-muted-foreground"}`,
  };


  return (
    <Link href={href} className={classes[variant]} aria-current={active ? "page" : undefined}>
      {children}
      {live ? (
        // A hunt is running: a pulsing dot instead of a count.
        <span className={variant === "tab" ? "absolute top-1 left-1/2 ml-2.5 flex size-2" : "ml-auto flex size-2"} title="A hunt is running">
          <span className="absolute inline-flex size-2 animate-ping rounded-full bg-primary opacity-60" />
          <span className="relative inline-flex size-2 rounded-full bg-primary" />
          <span className="sr-only">(running)</span>
        </span>
      ) : (
        count != null && count > 0 && variant !== "tab" && (
          <span className="ml-auto font-mono text-[12px] text-muted-foreground tabular-nums">{count}</span>
        )
      )}
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Task watcher: shows running background work and refreshes pages when it finishes
// ---------------------------------------------------------------------------

const TASK_LABEL: Record<TaskType, string> = {
  pipeline: "Full pipeline",
  scrape: "Scraping LinkedIn",
  score: "Scoring jobs",
  tailor: "Tailoring CV",
  render_cv: "Rendering PDF",
  prep: "Interview prep",
  apply: "Apply assistant",
  parse_cv: "Reading your CV",
  message: "Writing message",
  outreach: "Drafting small talk",
  hunt: "Job hunt",
  hunt_source: "Scraping one source",
  refilter: "Re-checking postings",
  enrich: "Filling in descriptions",
  signin: "Waiting for sign-in",
};

export function TaskWatcher() {
  const router = useRouter();
  const [active, setActive] = useState<TaskRow[]>([]);
  const [failed, setFailed] = useState<{ id: number; type: TaskType; error: string | null }[]>([]);
  /** Finished task ids already seen; null until the first poll, so old tasks don't count as new. */
  const seen = useRef<Set<number> | null>(null);
  // Clock for elapsed time and estimates, advanced on every poll (render must stay pure).
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let stop = false;
    const poll = async (): Promise<boolean> => {
      try {
        const res = await fetch("/api/tasks", { cache: "no-store" });
        const data = (await res.json()) as {
          active: TaskRow[];
          recent: { id: number; type: TaskType; status: string; error: string | null }[];
        };
        if (stop) return false;
        setActive(data.active);
        setNow(Date.now());
        const fresh = seen.current ? data.recent.filter((r) => !seen.current!.has(r.id)) : [];
        if (fresh.length) {
          router.refresh();
          const newFailures = fresh.filter((r) => r.status === "failed").map((r) => ({ id: r.id, type: r.type, error: r.error }));
          // Keep failures you have not dismissed yet; add the new ones.
          if (newFailures.length) setFailed((x) => [...x.filter((f) => !newFailures.some((n) => n.id === f.id)), ...newFailures]);
        }
        seen.current = new Set([...(seen.current ?? []), ...data.recent.map((r) => r.id)]);
        return data.active.length > 0;
      } catch {
        /* dev server restarting */
        return false;
      }
    };
    // Every 2 s while something runs, every 10 s when idle; a task you start polls at once.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      clearTimeout(timer);
      const busy = await poll();
      if (!stop) timer = setTimeout(run, busy ? 2000 : 10_000);
    };
    void run();
    addEventListener("trackjob:tasks", run);
    return () => {
      stop = true;
      clearTimeout(timer);
      removeEventListener("trackjob:tasks", run);
    };
  }, [router]);

  return (
    <div className="space-y-2">
      {failed.map((f) => (
        <div key={f.id} className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-800">
          <div className="flex justify-between font-medium">
            {TASK_LABEL[f.type]} failed
            <button aria-label="Dismiss error" onClick={() => setFailed((x) => x.filter((y) => y.id !== f.id))}>×</button>
          </div>
          <div className="mt-0.5 line-clamp-4 break-words">{f.error}</div>
        </div>
      ))}
      {active.map((t) => {
        const view = taskProgress(t.progress, t.started_at, now);
        const queuedMs = Math.max(0, now - Date.parse(t.created_at));
        const anyRunning = active.some((a) => a.status === "running");
        return (
          <div key={t.id} className="rounded-lg border border-zinc-200 bg-white p-2 text-xs">
            <div className="flex items-center justify-between gap-2 font-medium text-zinc-800">
              <span className="flex items-center gap-1.5">
                {t.status === "running" ? <Loader2 aria-hidden className="size-3 animate-spin" /> : <span aria-hidden className="size-1.5 rounded-full bg-zinc-300" />}
                {TASK_LABEL[t.type] ?? t.type}
              </span>
              {t.status === "queued" && (
                <button className="text-zinc-500 hover:text-zinc-700" onClick={() => cancelTask(t.id)}>
                  cancel
                </button>
              )}
            </div>
            {t.status === "running" && view.percent !== null && (
              <div
                role="progressbar"
                aria-label={`${TASK_LABEL[t.type] ?? t.type} progress`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={view.percent}
                className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-zinc-100"
              >
                <div className="h-full rounded-full bg-blue-600 transition-[width] duration-500" style={{ width: `${view.percent}%` }} />
              </div>
            )}
            {t.status === "running" && (
              <div className="mt-1 flex flex-wrap justify-between gap-x-2 tabular-nums text-zinc-600">
                <span>{view.total !== null ? `${view.done}/${view.total} · ${view.percent}%` : `Running ${formatDuration(view.elapsedMs)}`}</span>
                {view.total !== null && (
                  <span>{view.etaMs !== null ? `~${formatDuration(view.etaMs)} left · done ${finishClock(view.etaMs, now)}` : "Estimating…"}</span>
                )}
              </div>
            )}
            {t.status === "queued" && (
              <div className={`mt-0.5 ${!anyRunning && queuedMs > STUCK_QUEUE_MS ? "text-amber-700" : "text-zinc-500"}`}>
                {anyRunning
                  ? `Waiting for the task above to finish · ${formatDuration(queuedMs)}`
                  : queuedMs > STUCK_QUEUE_MS
                    ? `Not started after ${formatDuration(queuedMs)}. The worker may be down: check Docker is running and restart pnpm dev.`
                    : "Starting…"}
              </div>
            )}
            {t.progress && view.total === null && <div className="mt-0.5 line-clamp-3 text-zinc-500">{t.progress}</div>}
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Buttons that enqueue background tasks
// ---------------------------------------------------------------------------

export function TaskButton({
  type,
  payload,
  children,
  className = "btn",
  confirm,
  label,
}: {
  type: TaskType;
  payload?: Record<string, unknown>;
  children: ReactNode;
  className?: string;
  confirm?: string;
  /** Accessible name when the visible text repeats on the page ("Tailor" on every row). */
  label?: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [started, setStarted] = useState(false);
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        className={className}
        aria-label={label}
        disabled={pending}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          setError(null);
          start(async () => {
            const res = await runTask(type, payload);
            if (!res.ok) setError(res.error);
            else {
              setStarted(true);
              dispatchEvent(new Event("trackjob:tasks"));
            }
          });
        }}
      >
        {pending && <Loader2 className="size-3.5 animate-spin" />}
        {children}
      </button>
      {error && <span role="alert" className="mt-1 max-w-xs text-xs text-red-700">{error}</span>}
      <span role="status" className="sr-only">{pending ? "Starting…" : started ? "Started. Progress shows in Activity." : ""}</span>
    </span>
  );
}

export function StageSelect({ jobId, stage, compact }: { jobId: number; stage: Stage; compact?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Status"
      className={`input ${compact ? "w-auto py-1 text-xs" : "w-auto"}`}
      value={stage}
      disabled={pending}
      onChange={(e) => {
        const next = e.target.value as Stage;
        start(() => setJobStage(jobId, next));
      }}
    >
      {STAGES.map((s) => (
        <option key={s} value={s}>
          {STAGE_LABEL[s]}
        </option>
      ))}
    </select>
  );
}

/** Status picker that looks like a pill but is a native select (keyboard + screen reader friendly). */
export function StatusSelect({ jobId, stage, options, dot, label = "Change status" }: { jobId: number; stage: Stage; options: Stage[]; dot: string; label?: string }) {
  const [pending, start] = useTransition();
  const [value, setValue] = useState(stage);
  const [saved, setSaved] = useState(false);
  return (
    <span className={`relative inline-flex h-7 max-w-full items-center rounded-md bg-card shadow-[0_0_0_1px_var(--border)] hover:bg-muted ${pending ? "opacity-60" : ""}`}>
      <span aria-hidden className={`pointer-events-none absolute left-2 size-1.5 rounded-full ${dot}`} />
      <select
        aria-label={label}
        className="h-full max-w-full min-w-0 cursor-pointer appearance-none truncate rounded-md bg-transparent pr-6 pl-5 text-[12.5px] font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        value={value}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as Stage;
          setValue(next);
          setSaved(false);
          start(async () => {
            await setJobStage(jobId, next);
            setSaved(true);
          });
        }}
      >
        {(options.includes(stage) ? options : [stage, ...options]).map((s) => (
          <option key={s} value={s}>
            {STAGE_LABEL[s]}
          </option>
        ))}
      </select>
      <svg aria-hidden viewBox="0 0 12 12" className="pointer-events-none absolute right-2 size-2.5 text-muted-foreground"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <span role="status" className="sr-only">{pending ? "Saving status…" : saved ? "Status saved" : ""}</span>
    </span>
  );
}

/** Page title in the top bar, from the route. */
const TITLES: [RegExp, string][] = [
  [/^\/$/, "Today"],
  [/^\/hunt/, "Hunt"],
  [/^\/jobs\/new/, "Add a job"],
  [/^\/jobs\/\d+/, "Job details"],
  [/^\/jobs/, "Find jobs"],
  [/^\/queue/, "Apply"],
  [/^\/tracker/, "Track"],
  [/^\/prep/, "Interview prep"],
  [/^\/answers/, "Answer bank"],
  [/^\/profile/, "Profile & CV"],
  [/^\/activity/, "Activity"],
  [/^\/settings/, "Settings"],
];

export function TopbarTitle() {
  const path = usePathname();
  const title = TITLES.find(([re]) => re.test(path))?.[1] ?? "TrackJob";
  const cls = "min-w-0 flex-1 truncate text-[18px] leading-6 font-semibold lg:text-[20px] lg:leading-7";
  // A job page has its own h1 (the job title); keep one h1 per page.
  if (/^\/jobs\/\d+/.test(path)) return <p className={cls}>{title}</p>;
  return <h1 className={cls}>{title}</h1>;
}

export function ActionButton({
  action,
  children,
  className = "btn",
  confirm,
  label,
  pressed,
}: {
  action: () => Promise<unknown>;
  children: ReactNode;
  className?: string;
  confirm?: string;
  /** Accessible name for icon-only buttons. */
  label?: string;
  /** For toggles (star): exposes aria-pressed. */
  pressed?: boolean;
}) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={pending}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          await action();
        });
      }}
    >
      {pending && <Loader2 className="size-3.5 animate-spin" />}
      {children}
    </button>
  );
}

/** "17s ago" that keeps counting: every second for the first minute, then every 30s. */
export function PostedAgo({ iso, className }: { iso: string; className?: string }) {
  const [now, setNow] = useState(() => Date.now());
  const fresh = now - toDate(iso).getTime() < 60_000;
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), fresh ? 1_000 : 30_000);
    return () => clearInterval(id);
  }, [fresh]);
  return (
    <span className={className} suppressHydrationWarning title={toDate(iso).toLocaleString()}>
      {ageLabel(iso, now)}
    </span>
  );
}
