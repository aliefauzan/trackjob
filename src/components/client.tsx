"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ComponentProps, type ReactNode } from "react";
import { cancelTask, runTask } from "@/app/actions";
import { type TaskRow, type TaskType } from "@/lib/types";
import { failureCard } from "@/lib/task-failure";
import { laterRefresh } from "./later-refresh";
import { reach, reachError, sentToLogin } from "./offline";
import { ageLabel, toDate } from "./ui";
import { cardProgress, finishClock, formatDuration, progressText, STUCK_QUEUE_MS, toastCards } from "@/lib/task-progress";

// ---------------------------------------------------------------------------
// Sidebar nav link with active state
// ---------------------------------------------------------------------------

/** Pages that have no menu entry of their own light up the one they belong to. */
const OWNED: Record<string, RegExp> = {
  "/": /^\/$/,
  "/jobs": /^\/(jobs(\/new)?|hunt)$/,
  "/lamaran": /^\/lamaran/,
  "/profile": /^\/(profile|answers)/,
  "/settings": /^\/(settings|activity)/,
  "/menu": /^\/(menu|prep|analitik|profile|answers|settings|activity)/,
};

export function NavLink({ href, children, count, variant = "side", live = false }: { href: string; children: ReactNode; count?: number; variant?: "side" | "tab"; live?: boolean }) {
  const path = usePathname();
  const active = OWNED[href]?.test(path) ?? (path === href || path.startsWith(`${href}/`));
  const classes = {
    side: `flex h-[38px] items-center gap-2.5 rounded-[9px] px-2.5 text-[15px] leading-[21px] transition-colors ${active ? "bg-nav-active font-semibold text-foreground" : "text-[#45413f] hover:bg-white/45 hover:text-foreground"}`,
    tab: `relative flex min-w-0 flex-1 flex-col items-center justify-center gap-[3px] py-1 text-[12px] leading-4 ${active ? "font-semibold text-foreground" : "text-muted-foreground"}`,
  };

  return (
    <Link href={href} className={classes[variant]} aria-current={active ? "page" : undefined}>
      {children}
      {live ? (
        // A search is running: a pulsing dot instead of a count.
        <span className={variant === "tab" ? "absolute top-1 left-1/2 ml-2.5 flex size-2" : "ml-auto flex size-2"} title="Lagi nyari loker">
          <span className="absolute inline-flex size-2 animate-ping rounded-full bg-foreground opacity-50" />
          <span className="relative inline-flex size-2 rounded-full bg-foreground" />
          <span className="sr-only">(lagi jalan)</span>
        </span>
      ) : (
        count != null && count > 0 && variant !== "tab" && <span className="ml-auto text-[13px] font-normal text-muted-foreground tabular-nums">{count.toLocaleString("id-ID")}</span>
      )}
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Task watcher: shows running background work and refreshes pages when it finishes
// ---------------------------------------------------------------------------

const TASK_LABEL: Record<TaskType, string> = {
  pipeline: "Cari, nilai, dan bikin CV",
  scrape: "Ambil loker LinkedIn",
  score: "Nilai loker",
  tailor: "Bikin CV",
  render_cv: "Bikin PDF",
  prep: "Bahan interview",
  parse_cv: "Baca CV lo",
  message: "Tulis pesan",
  outreach: "Siapin sapaan",
  hunt: "Cari loker",
  hunt_source: "Cari di satu situs",
  refilter: "Cek ulang loker",
  enrich: "Lengkapi isi loker",
  signin: "Nunggu login",
};

/** Shows a message in the task cards, for controls that have no room for one of their own. */
export const tell = (message: string) => dispatchEvent(new CustomEvent("trackjob:problem", { detail: message }));

export function TaskWatcher() {
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    const show = (e: Event) => setProblem((e as CustomEvent<string>).detail);
    addEventListener("trackjob:problem", show);
    return () => removeEventListener("trackjob:problem", show);
  }, []);
  const router = useRouter();
  const [active, setActive] = useState<TaskRow[]>([]);
  const [failed, setFailed] = useState<{ id: number; type: TaskType; error: string | null }[]>([]);
  /** Finished task ids already seen; null until the first poll, so old tasks don't count as new. */
  const seen = useRef<Set<number> | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const wasHidden = useRef(false);
  // Clock for elapsed time and estimates, advanced on every poll (render must stay pure).
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let stop = false;
    const page = laterRefresh(() => router.refresh());
    const poll = async (): Promise<boolean> => {
      try {
        const res = await fetch("/api/tasks", { cache: "no-store" });
        if (stop) return false;
        setSignedOut(sentToLogin(res));
        const data = (await res.json()) as {
          active: TaskRow[];
          recent: { id: number; type: TaskType; status: string; error: string | null }[];
          /** Failed tasks whose work was started again since. */
          redone: number[];
        };
        if (stop) return false;
        // Back to a tab that was hidden: another tab, the terminal or the night changed what it shows.
        // Only after an answer, because a refresh without a server replaces the page with an error.
        if (wasHidden.current && document.visibilityState === "visible") {
          wasHidden.current = false;
          page.want();
        }
        // A refresh that waited for a dialog: closing one asks for a poll (see Modal).
        page.flush();
        setActive(data.active);
        setNow(Date.now());
        const fresh = seen.current ? data.recent.filter((r) => !seen.current!.has(r.id)) : [];
        if (fresh.length) {
          page.want();
          const newFailures = fresh.filter((r) => r.status === "failed").map((r) => ({ id: r.id, type: r.type, error: r.error }));
          // Keep failures you have not dismissed yet; add the new ones.
          if (newFailures.length) setFailed((x) => [...x.filter((f) => !newFailures.some((n) => n.id === f.id)), ...newFailures]);
        }
        setFailed((x) => (x.some((f) => data.redone.includes(f.id)) ? x.filter((f) => !data.redone.includes(f.id)) : x));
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
    const onVisible = () => {
      if (document.visibilityState === "hidden") wasHidden.current = true;
      else void run();
    };
    addEventListener("trackjob:tasks", run);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop = true;
      clearTimeout(timer);
      removeEventListener("trackjob:tasks", run);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [router]);

  // On a phone the cards float over the page: the page gets that much more room at the bottom,
  // so every button can be scrolled out from under them. (On a laptop they sit in the sidebar.)
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const root = document.documentElement;
    const watch = new ResizeObserver(() => root.style.setProperty("--toast-h", `${el.offsetHeight}px`));
    watch.observe(el);
    return () => {
      watch.disconnect();
      root.style.removeProperty("--toast-h");
    };
  }, []);

  const cards = toastCards(active);
  const moreFailed = failed.length - 1;
  return (
    <div ref={box} className="max-h-[40dvh] space-y-2 overflow-y-auto lg:max-h-[max(9rem,calc(100dvh-27rem))]">
      {signedOut && (
        <div role="alert" className="rounded-[14px] bg-tone-red p-3 text-[13px] text-destructive shadow-lg">
          <p className="font-medium">Lo sudah keluar dari TrackJob</p>
          <a href={`/login?${new URLSearchParams({ next: location.pathname + location.search })}`} className="mt-1 inline-block font-medium underline underline-offset-3">Masuk lagi</a>
        </div>
      )}
      {problem && (
        <div role="alert" className="flex items-start justify-between gap-2 rounded-[14px] bg-tone-red p-3 text-[13px] font-medium text-destructive shadow-lg">
          {problem}
          <button type="button" aria-label="Tutup pesan" className="-m-2 flex size-8 shrink-0 items-center justify-center max-md:size-10" onClick={() => setProblem(null)}>×</button>
        </div>
      )}
      {moreFailed > 0 && (
        <p className="flex items-center justify-between gap-3 rounded-[14px] bg-tone-red px-3 py-2 text-[13px] text-destructive shadow-lg">
          <Link href="/activity" className="font-medium underline underline-offset-3">{moreFailed} tugas lain juga gagal</Link>
          <button type="button" className="font-medium" onClick={() => setFailed([])}>Tutup semua</button>
        </p>
      )}
      {failed.slice(-1).map((f) => {
        const { text, fix } = failureCard(f.error);
        return (
          <div key={f.id} role="status" className="rounded-[14px] bg-tone-red p-3 text-[13px] text-destructive shadow-lg">
            <div className="flex items-start justify-between gap-2 font-medium">
              {TASK_LABEL[f.type]} gagal
              <button type="button" aria-label="Tutup pesan" className="-m-2 flex size-8 shrink-0 items-center justify-center max-md:size-10" onClick={() => setFailed((x) => x.filter((y) => y.id !== f.id))}>×</button>
            </div>
            <div className="mt-0.5 line-clamp-5 [overflow-wrap:anywhere]">{text}</div>
            {fix && <Link href={fix.href} className="mt-1 inline-block font-medium underline underline-offset-3">{fix.label}</Link>}
          </div>
        );
      })}
      {cards.shown.map((t) => {
        const view = cardProgress(t, now);
        const queuedMs = Math.max(0, now - Date.parse(t.created_at));
        const anyRunning = active.some((a) => a.status === "running");
        return (
          <div key={t.id} className="rounded-[14px] border border-border bg-card p-3 text-[13px] shadow-lg">
            <div className="flex items-center justify-between gap-2 font-medium text-foreground">
              <span className="flex items-center gap-1.5">
                {t.status === "running" ? <Loader2 aria-hidden className="size-3 animate-spin" /> : <span aria-hidden className="size-1.5 rounded-full bg-border-strong" />}
                {TASK_LABEL[t.type] ?? t.type}
              </span>
              {t.status === "queued" && (
                <button className="text-muted-foreground hover:text-foreground" onClick={() => cancelTask(t.id)}>
                  batal
                </button>
              )}
            </div>
            {t.status === "running" && view.percent !== null && (
              <div
                role="progressbar"
                aria-label={`${TASK_LABEL[t.type] ?? t.type} berjalan`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={view.percent}
                className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-recessed"
              >
                <div className="h-full rounded-full bg-foreground transition-[width] duration-500" style={{ width: `${view.percent}%` }} />
              </div>
            )}
            {t.status === "running" && (
              <div className="mt-1 flex flex-wrap justify-between gap-x-2 tabular-nums text-muted-foreground">
                <span>{view.total !== null ? `${view.done}/${view.total} · ${view.percent}%` : `Jalan ${formatDuration(view.elapsedMs)}`}</span>
                {view.total !== null && (
                  <span>{view.etaMs !== null ? `sisa ~${formatDuration(view.etaMs)}, selesai ${finishClock(view.etaMs, now)}` : "Lagi dihitung…"}</span>
                )}
              </div>
            )}
            {t.status === "queued" && (
              <div className={`mt-0.5 ${!anyRunning && queuedMs > STUCK_QUEUE_MS ? "text-warning" : "text-muted-foreground"}`}>
                {anyRunning
                  ? `Nunggu tugas di atas selesai, ${formatDuration(queuedMs)}`
                  : queuedMs > STUCK_QUEUE_MS
                    ? `Belum mulai setelah ${formatDuration(queuedMs)}. Cek Docker, lalu jalankan ulang TrackJob.`
                    : "Mulai…"}
              </div>
            )}
            {/* The bar already says "3/9"; the text adds something when there is no bar, or when some failed. */}
            {progressText(t.progress) && (view.total === null || / failed/.test(t.progress ?? "")) && <div className="mt-0.5 text-muted-foreground">{progressText(t.progress)}</div>}
          </div>
        );
      })}
      {cards.more > 0 && (
        <Link href="/activity" className="block rounded-[14px] border border-border bg-card px-3 py-2 text-[13px] font-medium text-[#45413f] shadow-lg hover:text-foreground">
          {cards.more} tugas lain lagi antre atau jalan
        </Link>
      )}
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
            const res = await reach(runTask(type, payload));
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
      {error && <span role="alert" className="mt-1 max-w-xs text-[13px] text-destructive">{error}</span>}
      <span role="status" className="sr-only">{pending ? "Mulai…" : started ? "Sudah jalan. Lihat di Aktivitas." : ""}</span>
    </span>
  );
}

/**
 * A form for a server action. Refused or no connection: it says why (a dialog covers the task cards) and what was typed stays.
 * Saved: the form is empty again, the dialog around it closes, and a task that it started shows at once.
 */
export function TaskForm({ action, children, ...rest }: { action: (fd: FormData) => Promise<{ ok: boolean; error?: string } | void> } & Omit<ComponentProps<"form">, "action" | "onSubmit">) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const typedIn = useRef<HTMLElement | null>(null);
  // The disabled fieldset takes the focus away: after a refusal the keyboard goes on where it was.
  useEffect(() => {
    if (!pending && error) typedIn.current?.focus();
  }, [pending, error]);
  return (
    <form
      {...rest}
      // onSubmit, not action: a form action clears the form also when it was refused, and a lost connection replaces the whole page.
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fd = new FormData(form, (e.nativeEvent as SubmitEvent).submitter);
        typedIn.current = document.activeElement as HTMLElement | null;
        start(async () => {
          const failed = reachError(await reach(action(fd)));
          setError(failed);
          if (failed) return;
          form.reset();
          form.closest("dialog")?.close();
          dispatchEvent(new Event("trackjob:tasks"));
        });
      }}
    >
      <fieldset disabled={pending} className="contents">{children}</fieldset>
      {error && <p role="alert" className="mt-2 basis-full text-[14px] leading-5 text-destructive">{error}</p>}
    </form>
  );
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
          const failed = reachError(await reach(action()));
          if (failed) tell(failed);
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
