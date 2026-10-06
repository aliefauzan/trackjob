"use client";

import Link from "next/link";
import { BookOpen, CalendarClock, Clock } from "lucide-react";
import { useOptimistic, useState, useTransition } from "react";
import { setJobStage } from "@/app/actions";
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
      <label className="mb-3 flex items-center gap-2 text-sm text-zinc-600">
        <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show rejected
      </label>
      <div className="flex gap-3 overflow-x-auto pb-4">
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
              className={`flex w-64 shrink-0 flex-col rounded-xl border p-2 transition ${
                dragOver === stage ? "border-zinc-900 bg-zinc-100" : `border-zinc-200 ${COLUMN_TONE[stage] ?? "bg-zinc-50"}`
              }`}
            >
              <div className="flex items-center justify-between px-1.5 pt-1 pb-2">
                <span className="text-xs font-semibold tracking-wide text-zinc-700 uppercase">{STAGE_LABEL[stage]}</span>
                <span className="text-xs text-zinc-400 tabular-nums">{col.length}</span>
              </div>
              <div className="flex min-h-24 flex-col gap-2">
                {col.map((c) => {
                  const idle = daysSince(c.stageUpdatedAt);
                  const stale = c.stage === "applied" && idle != null && idle >= followUpDays;
                  return (
                    <div
                      key={c.id}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", String(c.id))}
                      className="cursor-grab rounded-lg border border-zinc-200 bg-white p-2.5 shadow-xs active:cursor-grabbing"
                    >
                      <Link href={`/jobs/${c.id}`} className="block text-sm leading-snug font-medium hover:underline">
                        {c.title}
                      </Link>
                      <div className="mt-0.5 truncate text-xs text-zinc-500">{c.company}</div>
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
                    </div>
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
