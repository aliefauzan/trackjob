import { Check } from "lucide-react";
import type { ApplyRun } from "@/lib/types";
import { Points } from "./ui";

/** What the assistant filled in on the form, and what it left empty. */
export function ApplyRunCard({ run }: { run: ApplyRun }) {
  if (!run.answers.length && !run.blanks.length) return null;
  return (
    <div className="space-y-3.5">
      {run.answers.length > 0 && (
        <section className="card card-pad">
          <h2 className="h-section">Yang diisi asisten di form</h2>
          <p className="mt-0.5 text-[14px] leading-5 text-muted-foreground">Jadi lo tau persis apa yang terkirim</p>
          <dl className="mt-4">
            {run.answers.map((a, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 border-t border-border py-3 text-[14px] leading-5 last:pb-0 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
                <dt className="text-muted-foreground [overflow-wrap:anywhere]">{a.question}</dt>
                <dd className="font-medium whitespace-pre-line [overflow-wrap:anywhere] max-sm:col-start-1">{a.answer || "Kosong"}</dd>
                <dd aria-hidden className="text-success max-sm:col-start-2 max-sm:row-span-2 max-sm:row-start-1"><Check className="size-4" strokeWidth={2.2} /></dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <Points tone="amber" title={`${run.blanks.length} isian dikosongin`} items={run.blanks.map((b) => <><span className="font-medium">{b.question}.</span> {b.reason}</>)} />
    </div>
  );
}
