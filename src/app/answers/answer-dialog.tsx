"use client";

import { Loader2, Plus } from "lucide-react";
import { useState, useTransition, type ReactNode } from "react";
import { removeAnswer, saveAnswer } from "@/app/actions";
import { Modal } from "@/components/modal";
import { reachError } from "@/components/offline";
import { questionName } from "@/lib/answer-topics";

interface Row {
  id?: number;
  question: string;
  answer: string;
  tags: string;
}

/** Opens one answer. A row with a question but no answer is a question to answer for the first time. */
export function AnswerButton({ row, className, children }: { row: Row; className: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const isNew = !row.question;
  const name = questionName(row.question);

  const run = (work: () => Promise<unknown>, failed: string) =>
    start(async () => {
      setError(null);
      try {
        const problem = reachError(await work());
        if (problem) setError(problem);
        else setOpen(false);
      } catch {
        setError(failed);
      }
    });

  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-label={isNew ? undefined : `${row.answer ? "Ubah" : "Jawab"}: ${name}`}>{children}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={isNew ? "Tambah jawaban" : row.answer ? "Ubah jawaban" : name} sub="Tulis sebahasa sama formnya. Buat pertanyaan ya atau tidak, tulis Yes atau No saja">
        <form
          // onSubmit, not action: a form action clears what was typed when the answer is refused.
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            run(() => saveAnswer(fd), "Belum kesimpan. Coba lagi.");
          }}
        >
          {/* Locked while it saves: the dialog closes after that, with everything typed meanwhile. */}
          <fieldset disabled={pending} className="min-w-0 space-y-4">
            {row.id && <input type="hidden" name="id" value={row.id} />}
            <div>
              <label className="label" htmlFor="answer-question">Pertanyaan di form</label>
              <input id="answer-question" name="question" className="input" defaultValue={row.question} placeholder="misal Are you willing to work on weekends?" required />
            </div>
            <div>
              <label className="label" htmlFor="answer-text">Jawaban lo</label>
              <textarea id="answer-text" name="answer" rows={4} className="input" defaultValue={row.answer} />
            </div>
            <div>
              <label className="label" htmlFor="answer-tags">Label, pisahin pakai koma (boleh kosong)</label>
              <input id="answer-tags" name="tags" className="input" defaultValue={row.tags} placeholder="misal location" />
            </div>
            {error && <p role="alert" className="text-[14px] leading-5 text-destructive">{error}</p>}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {row.id && (
                <button type="button" className="btn btn-lg btn-danger" disabled={pending} onClick={() => window.confirm(`Hapus "${name}"?`) && run(() => removeAnswer(row.id!), "Belum kehapus. Coba lagi.")}>Hapus</button>
              )}
              <span className="flex-1" />
              <button type="button" className="btn btn-lg" onClick={() => setOpen(false)}>Batal</button>
              <button className="btn btn-lg btn-primary" disabled={pending}>
                {pending && <Loader2 aria-hidden className="size-4 animate-spin" />} Simpan
              </button>
            </div>
          </fieldset>
        </form>
      </Modal>
    </>
  );
}

export function AddAnswer() {
  return (
    <AnswerButton row={{ question: "", answer: "", tags: "" }} className="btn btn-primary">
      <Plus aria-hidden className="size-3.5" strokeWidth={2.2} /> Tambah jawaban
    </AnswerButton>
  );
}
