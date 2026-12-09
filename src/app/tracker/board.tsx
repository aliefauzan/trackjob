"use client";

import Link from "next/link";
import { BookOpen, CalendarClock, Clock, FileText } from "lucide-react";
import { useOptimistic, useState, useTransition } from "react";
import { setJobStage } from "@/app/actions";
import { calendarDays, CompanyLogo, ScoreBadge } from "@/components/ui";
import { STAGE_LABEL, type Stage } from "@/lib/types";

interface BoardCard {
  id: number;
  title: string;
  company: string;
  logo: string | null;
  stage: Stage;
  score: number | null;
  stageUpdatedAt: string;
  appliedAt: string | null;
  interviewAt: string | null;
  nextActionAt: string | null;
  hasPrep: boolean;
  cvDocUrl: string | null;
}

const COLUMN_TONE: Partial<Record<Stage, string>> = {
  offer: "bg-emerald-50",
  accepted: "bg-emerald-100",
  rejected: "bg-red-50/60",
};

/** Calendar days, like the list view, so "follow up" flips on the same day in both. */
function daysSince(iso: string | null) {
  return iso ? calendarDays(iso) : null;
}

export function Board({ cards, stages, followUpDays }: { cards: BoardCard[]; stages: Stage[]; followUpDays: number }) {
  const [optimistic, move] = useOptimistic(cards, (state, { id, stage }: { id: number; stage: Stage }) =>
    state.map((c) => (c.id === id ? { ...c, stage, stageUpdatedAt: new Date().toISOString() } : c)),
  );
  const [, start] = useTransition();
  const [dragOver, setDragOver] = useState<Stage | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const visible = showClosed ? stages : stages.filter((s) => s !== "rejected");

  const drop = (stage: Stage, id: number) => {
    const card = optimistic.find((c) => c.id === id);
    if (!card || card.stage === stage) return;
    start(async () => {
      move({ id, stage });
      await setJobStage(id, stage);
    });
  };

  return (
    <>
      <label className="mb-4 inline-flex cursor-pointer items-center gap-2 rounded-xl border border-black/[0.06] bg-white/70 px-3 py-2 text-xs font-medium text-zinc-600 shadow-xs transition hover:bg-white">
        <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Include rejected applications
      </label>
      <p className="mb-3 text-xs text-muted-foreground">
        Drag a card, or use the status menu on each card, to change its status. Scroll sideways for later stages →
      </p>
      <div className="relative -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-5 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8" role="region" aria-label="Board columns" tabIndex={0}>
        {visible.map((stage) => {
          const col = optimistic.filter((c) => c.stage === stage);
          return (
            <div
              key={stage}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(stage);
              }}
              onDragLeave={() => setDragOver((s) => (s === stage ? null : s))}
              onDrop={(e) => {
                setDragOver(null);
                drop(stage, Number(e.dataTransfer.getData("text/plain")));
              }}
              className={`flex min-h-[24rem] w-72 shrink-0 snap-start flex-col rounded-2xl border p-2.5 transition duration-200 ${
                dragOver === stage ? "border-emerald-600 bg-emerald-50/70 shadow-[0_0_0_3px_rgba(5,150,105,0.08)]" : `border-black/[0.07] ${COLUMN_TONE[stage] ?? "bg-white/55"}`
              }`}
            >
              <div className="flex items-center justify-between px-1.5 pt-1 pb-3">
                <h3 className="text-xs font-semibold text-zinc-700">{STAGE_LABEL[stage]}</h3>
                <span className="flex size-6 items-center justify-center rounded-lg bg-white text-[11px] font-medium text-zinc-600 shadow-xs ring-1 ring-black/[0.055] tabular-nums">
                  {col.length}
                  <span className="sr-only"> applications</span>
                </span>
              </div>
              <div className="flex min-h-24 flex-1 flex-col gap-2">
                {col.length === 0 && (
                  <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-zinc-300/70 px-5 text-center text-xs leading-5 text-zinc-600">
                    Drag an application here
                  </div>
                )}
                {col.map((c) => {
                  // Same clock as the List view and Today: days since you applied while waiting for a reply.
                  const idle = daysSince(c.stage === "applied" ? (c.appliedAt ?? c.stageUpdatedAt) : c.stageUpdatedAt);
                  const stale = c.stage === "applied" && idle != null && idle >= followUpDays;
                  return (
                    <article
                      key={c.id}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", String(c.id))}
                      className="cursor-grab rounded-xl border border-black/[0.065] bg-white p-3 shadow-[0_5px_16px_rgba(23,32,29,0.055)] transition hover:-translate-y-0.5 hover:shadow-[0_9px_24px_rgba(23,32,29,0.09)] active:cursor-grabbing active:scale-[0.99]"
                    >
                      <div className="flex items-start gap-2.5">
                        <CompanyLogo src={c.logo} name={c.company} size={30} />
                        <div className="min-w-0 flex-1">
                          <Link href={`/jobs/${c.id}`} className="block text-sm leading-snug font-semibold text-zinc-900 hover:text-emerald-800">
                            {c.title}
                          </Link>
                          <div className="mt-0.5 truncate text-xs text-zinc-500">{c.company}</div>
                        </div>
                        <ScoreBadge score={c.score} />
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                        <span className={`inline-flex items-center gap-1 ${stale ? "font-medium text-amber-700" : ""}`}>
                          <Clock className="size-3" /> {idle ?? 0}d{stale && " · follow up"}
                        </span>
                        {c.interviewAt && (
                          <span className="inline-flex items-center gap-1 text-amber-700" suppressHydrationWarning>
                            {/* Formatted with the browser's locale; the server's may differ. */}
                            <CalendarClock className="size-3" />
                            {new Date(c.interviewAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                          </span>
                        )}
                        <select
                          aria-label={`Move ${c.title} at ${c.company} to`}
                          value={c.stage}
                          onChange={(e) => {
                            const to = e.target.value as Stage;
                            // Show the Rejected column, so the card does not seem to vanish.
                            if (to === "rejected") setShowClosed(true);
                            drop(to, c.id);
                          }}
                          className="ml-auto h-6 max-w-[8.5rem] cursor-pointer rounded-md bg-transparent px-1 text-[11px] text-zinc-600 shadow-[0_0_0_1px_var(--border)] hover:bg-zinc-50 max-md:h-10"
                        >
                          {stages.map((s) => (
                            <option key={s} value={s}>
                              {STAGE_LABEL[s]}
                            </option>
                          ))}
                        </select>
                        {c.cvDocUrl && (
                          <a href={c.cvDocUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-emerald-700 hover:underline" aria-label={`Open the CV sent to ${c.company} in Google Docs`}>
                            <FileText className="size-3" /> CV
                          </a>
                        )}
                        {c.hasPrep && (
                          <Link href={`/jobs/${c.id}?tab=prep`} className="inline-flex items-center gap-1 text-emerald-700 hover:underline">
                            <BookOpen className="size-3" /> prep
                          </Link>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
