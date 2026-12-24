import type { ApplyRun } from "@/lib/types";

/** What the assistant filled in on the form, and what it left empty. */
export function ApplyRunCard({ run }: { run: ApplyRun }) {
  return run.answers.length + run.blanks.length > 0 ? <section className="card card-pad">{run.answers.length} jawaban diisi</section> : null;
}
