"use client";

import Link from "next/link";
import { BookOpen, CalendarClock, Clock } from "lucide-react";
import { useOptimistic, useState, useTransition } from "react";
import { setJobStage } from "@/app/actions";
import { CompanyLogo, ScoreBadge } from "@/components/ui";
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
}

const COLUMN_TONE: Partial<Record<Stage, string>> = {
  offer: "bg-emerald-50",
  accepted: "bg-emerald-100",
  rejected: "bg-red-50/60",
};

function daysSince(iso: string | null) {
  if (!iso) return null;
  const t = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z").getTime();
  return Math.floor((Date.now() - t) / 86_400_000);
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
      <div className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-5 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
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
                <span className="text-xs font-semibold text-zinc-700">{STAGE_LABEL[stage]}</span>
                <span className="flex size-6 items-center justify-center rounded-lg bg-white text-[11px] font-medium text-zinc-500 shadow-xs ring-1 ring-black/[0.055] tabular-nums">{col.length}</span>
              </div>
              <div className="flex min-h-24 flex-1 flex-col gap-2">
                {col.length === 0 && (
                  <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-zinc-300/70 px-5 text-center text-xs leading-5 text-zinc-400">
                    Drag an application here
                  </div>
                )}
                {col.map((c) => {
                  const idle = daysSince(c.stageUpdatedAt);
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
                          <span className="inline-flex items-center gap-1 text-amber-700">
                            <CalendarClock className="size-3" />
                            {new Date(c.interviewAt).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                          </span>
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
