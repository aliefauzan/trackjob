"use client";

import { LayoutGrid, Play, SlidersHorizontal, Square } from "lucide-react";
import type { HuntRun } from "@/lib/hunt/types";
import { formatDuration } from "@/lib/task-progress";
import { STATUS_TONE, hhmm, runElapsedMs, runLabel, type ShownStatus } from "./view";

export interface HuntRunOptions {
  within: "6h" | "day" | "week" | "month";
  score: boolean;
  refilter: boolean;
  top: number;
}

/** Same defaults as `pnpm hunt`: a button hunt and a terminal hunt are the same thing. */
export const DEFAULT_RUN_OPTIONS: HuntRunOptions = { within: "week", score: true, refilter: true, top: 15 };

const WITHIN: { value: HuntRunOptions["within"]; label: string }[] = [
  { value: "6h", label: "6 hours" },
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

const RUN_TONE: Record<HuntRun["status"], ShownStatus> = { running: "running", done: "done", failed: "failed", stopped: "stopped" };

export function HuntHeader({
  run, runs, selected, onSelect, dead, totalNew, now, busy, pending, options, onOptions, onRunHunt, onStop, onTidy, message, showTidy,
}: {
  run: HuntRun | null;
  runs: HuntRun[];
  /** "live" follows the newest run; a number pins that run. */
  selected: "live" | number;
  onSelect: (v: "live" | number) => void;
  dead: boolean;
  totalNew: number;
  now: number;
  busy: string | null;
  pending: boolean;
  options: HuntRunOptions;
  onOptions: (o: HuntRunOptions) => void;
  onRunHunt: () => void;
  onStop: () => void;
  onTidy: () => void;
  message: string | null;
  showTidy: boolean;
}) {
  const running = run?.status === "running";
  const status: ShownStatus | null = run ? (dead ? "failed" : RUN_TONE[run.status]) : null;
  // A dead run is frozen at its last event, not counting up forever.
  const elapsed = run ? formatDuration(runElapsedMs(run, dead, now)) : null;

  return (
    <div className="card mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 text-[13px]">
      <div className="flex min-w-0 items-center gap-2">
        {status && <span aria-hidden className={`dot size-2 ${STATUS_TONE[status]}`} />}
        <span className="font-semibold">
          {!run ? "No hunt yet" : dead ? `No signal since ${hhmm(run.last_event_at)}` : run.stop_requested && running ? "Stopping…" : run.status === "running" ? "Running" : run.status === "done" ? "Done" : run.status === "failed" ? "Failed" : "Stopped"}
        </span>
        {run && <span className="text-muted-foreground">run #{run.id} · {run.kind} · from the {run.origin}</span>}
      </div>
      {run && (
        <div className="flex items-center gap-4 text-muted-foreground">
          <span>
            <span className="num text-foreground">{elapsed}</span> elapsed
          </span>
          <span>
            <span className="num text-foreground">{totalNew}</span> new
          </span>
        </div>
      )}

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="hunt-run-picker">Run</label>
        <select
          id="hunt-run-picker"
          className="input h-8 w-auto max-w-[18rem] text-[13px]"
          value={selected === "live" ? "live" : String(selected)}
          onChange={(e) => onSelect(e.target.value === "live" ? "live" : Number(e.target.value))}
        >
          <option value="live">Latest run (live)</option>
          {runs.map((r) => (
            <option key={r.id} value={r.id}>{runLabel(r)}</option>
          ))}
        </select>

        {showTidy && (
          <button type="button" className="btn btn-sm" onClick={onTidy} title="Put every node back in its default place">
            <LayoutGrid className="size-3.5" /> Tidy
          </button>
        )}

        <details className="relative">
          <summary className="btn btn-sm cursor-pointer list-none" title="Options for Run hunt">
            <SlidersHorizontal className="size-3.5" /> Options
          </summary>
          <div className="card absolute top-9 right-0 z-50 w-64 space-y-3 p-3 shadow-[0_0_0_1px_var(--border),0_8px_24px_rgb(0_0_0/0.12)]">
            <div>
              <div className="label">Posted within</div>
              <div className="segmented">
                {WITHIN.map((w) => (
                  <button
                    key={w.value}
                    type="button"
                    aria-pressed={options.within === w.value}
                    className={`rounded-md px-2 py-0.5 text-[13px] ${options.within === w.value ? "bg-card font-semibold shadow-[0_0_0_1px_var(--border)]" : "text-muted-foreground"}`}
                    onClick={() => onOptions({ ...options, within: w.value })}
                  >
                    {w.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={options.score} onChange={(e) => onOptions({ ...options, score: e.target.checked })} />
              Rate with Claude
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={options.refilter} onChange={(e) => onOptions({ ...options, refilter: e.target.checked })} />
              Re-check postings
            </label>
            <label className="flex items-center justify-between gap-2">
              Top matches
              <input
                type="number"
                min={1}
                max={50}
                className="input h-8 w-20"
                value={options.top}
                onChange={(e) => onOptions({ ...options, top: Math.min(50, Math.max(1, Number(e.target.value) || 15)) })}
              />
            </label>
          </div>
        </details>

        <span title={busy ?? undefined} className="inline-flex">
          <button type="button" className="btn btn-primary btn-sm" disabled={!!busy || pending} onClick={onRunHunt}>
            <Play className="size-3.5" /> {pending ? "Starting…" : "Run hunt"}
          </button>
        </span>
        {running && !dead && (
          <button type="button" className="btn btn-danger btn-sm" disabled={run.stop_requested} onClick={onStop} title="Stops at the next checkpoint; the job being saved finishes first.">
            <Square className="size-3.5" /> {run.stop_requested ? "Stopping…" : "Stop"}
          </button>
        )}
      </div>
      {message && <p className="w-full text-[12.5px] text-muted-foreground" role="status">{message}</p>}
    </div>
  );
}
