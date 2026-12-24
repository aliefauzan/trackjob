"use client";

import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { setJobStage } from "@/app/actions";
import { NOT_SAVED, SentDialog, type ApplyJob } from "@/components/apply-button";
import { Modal } from "@/components/modal";
import { reachError } from "@/components/offline";
import { CompanyLogo, num } from "@/components/ui";
import { columnOf, COLUMNS, type ColumnKey } from "@/lib/applications";
import { INTERVIEW_STAGES, STAGE_LABEL, type Stage } from "@/lib/types";
import { StepLine } from "./next-step";
import { StagePicker } from "./stage-picker";

export interface BoardCard extends ApplyJob {
  logo: string | null;
  stage: Stage;
  line: string;
  when: string | null;
  urgent: boolean;
}

const FIRST = 5;

export function Board({ cards, searching = false }: { cards: BoardCard[]; searching?: boolean }) {
  const [shown, move] = useOptimistic(cards, (state, { id, stage }: { id: number; stage: Stage }) =>
    state.map((c) => (c.id === id ? { ...c, stage, line: STAGE_LABEL[stage], when: null, urgent: false } : c)),
  );
  const [, start] = useTransition();
  const [over, setOver] = useState<ColumnKey | null>(null);
  const [all, setAll] = useState<ColumnKey[]>([]);
  /** A card dropped where one answer is still missing. */
  const [asking, setAsking] = useState<{ card: BoardCard; what: "round" | "sent" } | null>(null);
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState("");

  const save = (card: BoardCard, stage: Stage) => {
    setProblem("");
    start(async () => {
      move({ id: card.id, stage });
      try {
        const failed = reachError(await setJobStage(card.id, stage, undefined, card.stage));
        if (failed) return setProblem(`${card.company}: ${failed}`);
        setSaid(`${card.company} pindah ke ${STAGE_LABEL[stage]}`);
      } catch (e) {
        unstable_rethrow(e);
        setProblem(`${card.company}: ${NOT_SAVED}`);
      }
    });
  };
  /** From Siap dikirim to Nunggu balasan is "I sent it": ask what was sent, like the button does. */
  const pick = (card: BoardCard, stage: Stage) => {
    if (stage === card.stage) return;
    if (card.stage === "ready" && stage === "applied") setAsking({ card, what: "sent" });
    else save(card, stage);
  };
  const drop = (column: ColumnKey, id: number) => {
    const card = shown.find((c) => c.id === id);
    if (!card || columnOf(card.stage) === column) return;
    if (column === "active") setAsking({ card, what: "round" });
    else pick(card, COLUMNS.find((c) => c.key === column)!.stages[0]);
  };

  return (
    <>
      <p role="alert" className="mb-3 text-[14px] leading-5 text-destructive empty:hidden">{problem}</p>
      <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-4">
        {COLUMNS.map((column) => {
          const list = shown.filter((c) => columnOf(c.stage) === column.key);
          const open = all.includes(column.key);
          return (
            <section
              key={column.key}
              aria-labelledby={`kolom-${column.key}`}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(column.key);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === column.key ? null : o));
              }}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                drop(column.key, Number(e.dataTransfer.getData("text/plain")));
              }}
              className={`flex min-w-0 flex-col rounded-2xl bg-muted p-2.5 xl:min-h-[40rem] ${over === column.key ? "outline-2 outline-foreground" : ""}`}
            >
              <div className="flex items-center justify-between px-1.5 pt-1 pb-3.5">
                <h2 id={`kolom-${column.key}`} className="text-[15px] leading-[21px] font-semibold">{column.label}</h2>
                <span className="text-[15px] leading-[21px] text-[#45413f]">{num(list.length)}<span className="sr-only"> lamaran</span></span>
              </div>
              {list.length === 0 && <p className="px-1.5 pt-1 text-[14px] leading-5 text-muted-foreground">{searching ? "Nggak ada yang cocok." : column.empty}</p>}
              <ul className="space-y-2">
                {(open ? list : list.slice(0, FIRST)).map((c) => (
                  <li
                    key={c.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", String(c.id));
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    className="relative cursor-grab rounded-[14px] border border-border bg-card p-3.5 transition-colors hover:border-border-strong active:cursor-grabbing"
                  >
                    <div className="flex items-center gap-2.5">
                      <CompanyLogo src={c.logo} name={c.company} size={38} />
                      <div className="min-w-0 flex-1">
                        <Link href={c.stage === "ready" ? `/lamaran/kirim?job=${c.id}` : `/jobs/${c.id}`} draggable={false} className="block truncate pr-5 text-[15px] leading-5 font-semibold after:absolute after:inset-0 after:rounded-[14px] after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-primary pointer-coarse:pr-7">
                          {c.company}
                        </Link>
                        <p className="truncate text-[13px] leading-[19px] text-muted-foreground" title={c.title}>{c.title}</p>
                      </div>
                    </div>
                    <span className="absolute top-1.5 right-1.5 z-10">
                      <StagePicker look="menu" stage={c.stage} label={`Pindahin ${c.title} di ${c.company} ke`} onPick={(to) => pick(c, to)} />
                    </span>
                    <p className={`mt-2.5 text-[13px] leading-[18px] ${c.urgent ? "text-destructive" : "text-[#45413f]"}`}><StepLine text={c.line} when={c.when} /></p>
                  </li>
                ))}
              </ul>
              {list.length > FIRST && (
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setAll((x) => (open ? x.filter((k) => k !== column.key) : [...x, column.key]))}
                  className="mt-1.5 flex min-h-10 items-center self-start rounded-lg px-1.5 text-[13px] font-medium text-[#45413f] hover:text-foreground"
                >
                  {open ? "Tutup lagi" : `${num(list.length - FIRST)} lagi`}
                </button>
              )}
            </section>
          );
        })}
      </div>
      <p role="status" className="sr-only">{said}</p>

      {asking?.what === "sent" && <SentDialog job={asking.card} onClose={() => setAsking(null)} />}
      <Modal open={asking?.what === "round"} onClose={() => setAsking(null)} width={440} title="Sampai tahap mana?" sub={asking ? `${asking.card.company}, ${asking.card.title}` : undefined}>
        <div className="space-y-2">
          {INTERVIEW_STAGES.map((s) => (
            <button
              key={s}
              type="button"
              className="btn btn-lg w-full justify-start rounded-[10px]"
              onClick={() => {
                if (asking) save(asking.card, s);
                setAsking(null);
              }}
            >
              {STAGE_LABEL[s]}
            </button>
          ))}
        </div>
      </Modal>
    </>
  );
}
