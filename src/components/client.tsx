"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { cancelTask, runTask, setJobStage } from "@/app/actions";
import { STAGE_LABEL, STAGES, type Stage, type TaskRow, type TaskType } from "@/lib/types";

// ---------------------------------------------------------------------------
// Sidebar nav link with active state
// ---------------------------------------------------------------------------

export function NavLink({ href, children, variant = "side" }: { href: string; children: ReactNode; variant?: "side" | "top" | "menu" | "bottom" }) {
  const path = usePathname();
  const active = href === "/" ? path === "/" : path.startsWith(href);
  const classes = {
    side: `flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-sm transition ${active ? "bg-zinc-900 font-medium text-white" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"}`,
    top: `flex items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-medium transition ${active ? "bg-emerald-50 text-emerald-900 shadow-[inset_0_0_0_1px_rgba(13,118,110,0.08)]" : "text-zinc-600 hover:bg-black/[0.035] hover:text-zinc-950"}`,
    menu: `flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition ${active ? "bg-emerald-50 text-emerald-900" : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950"}`,
    bottom: `flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[10px] font-medium transition ${active ? "text-emerald-800" : "text-zinc-500"}`,
  };
  return (
    <Link href={href} className={classes[variant]} aria-current={active ? "page" : undefined}>
      {children}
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
};

export function TaskWatcher() {
  const router = useRouter();
  const [active, setActive] = useState<TaskRow[]>([]);
  const [failed, setFailed] = useState<{ id: number; type: TaskType; error: string | null }[]>([]);
  const last = useRef<number | null>(null);

  useEffect(() => {
    let stop = false;
    const poll = async () => {
      try {
        const res = await fetch("/api/tasks", { cache: "no-store" });
        const data = (await res.json()) as {
          active: TaskRow[];
          lastFinishedId: number;
          recent: { id: number; type: TaskType; status: string; error: string | null }[];
        };
        if (stop) return;
        setActive(data.active);
        if (last.current !== null && data.lastFinishedId !== last.current) {
          router.refresh();
          setFailed(data.recent.filter((r) => r.status === "failed" && r.id > (last.current ?? 0)).map((r) => ({ id: r.id, type: r.type, error: r.error })));
        }
        last.current = data.lastFinishedId;
      } catch {
        /* dev server restarting */
      }
    };
    poll();
    const t = setInterval(poll, 2000);
    return () => {
      stop = true;
      clearInterval(t);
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
      {active.map((t) => (
        <div key={t.id} className="rounded-lg border border-zinc-200 bg-white p-2 text-xs">
          <div className="flex items-center justify-between gap-2 font-medium text-zinc-800">
            <span className="flex items-center gap-1.5">
              {t.status === "running" ? <Loader2 className="size-3 animate-spin" /> : <span className="size-1.5 rounded-full bg-zinc-300" />}
              {TASK_LABEL[t.type] ?? t.type}
            </span>
            {t.status === "queued" && (
              <button className="text-zinc-400 hover:text-zinc-700" onClick={() => cancelTask(t.id)}>
                cancel
              </button>
            )}
          </div>
          {t.progress && <div className="mt-0.5 line-clamp-3 text-zinc-500">{t.progress}</div>}
        </div>
      ))}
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
}: {
  type: TaskType;
  payload?: Record<string, unknown>;
  children: ReactNode;
  className?: string;
  confirm?: string;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          setError(null);
          start(async () => {
            const res = await runTask(type, payload);
            if (!res.ok) setError(res.error);
          });
        }}
      >
        {pending && <Loader2 className="size-3.5 animate-spin" />}
        {children}
      </button>
      {error && <span className="mt-1 max-w-xs text-xs text-red-600">{error}</span>}
    </span>
  );
}

export function StageSelect({ jobId, stage, compact }: { jobId: number; stage: Stage; compact?: boolean }) {
  const [pending, start] = useTransition();
  return (
    <select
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

export function ActionButton({
  action,
  children,
  className = "btn",
  confirm,
}: {
  action: () => Promise<unknown>;
  children: ReactNode;
  className?: string;
  confirm?: string;
}) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      className={className}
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
