"use client";

import { Check, ChevronDown, Ellipsis, ExternalLink, ListChecks, Loader2, Pencil, Star, Trash2, X } from "lucide-react";
import { Fragment, useState, useTransition, type ReactNode } from "react";
import { addNote, deleteJob, setJobStage, setStar, updateJobDetails } from "@/app/actions";
import { ActionButton, tell } from "@/components/client";
import { Modal } from "@/components/modal";
import { reach, reachError } from "@/components/offline";
import { Popover, POPOVER_ITEM } from "@/components/popover";
import { TODO_MAX } from "@/lib/job-fields";
import { STAGE_LABEL, type JobRow, type Stage } from "@/lib/types";

/** What the dialogs need of a job, so the page does not send the whole posting to the browser. */
export type DialogJob = Pick<
  JobRow,
  "id" | "title" | "company" | "stage" | "starred" | "url" | "salary" | "salary_offer" | "notes" | "interview_at" | "next_action_at" | "next_action_note" | "contact_name" | "contact_email" | "waiting_on" | "todo"
>;

// ---------------------------------------------------------------------------
// Ganti tahap
// ---------------------------------------------------------------------------

/** All 14 stages, in the order an application goes through them. */
const STAGE_GROUPS: { label: string; stages: Stage[]; ends?: boolean }[] = [
  { label: "Belum dikirim", stages: ["new", "shortlisted", "ready"] },
  { label: "Sudah dikirim", stages: ["applied", "screening", "assessment", "interview_hr", "interview_user", "interview_final", "offer", "accepted"] },
  { label: "Selesai", stages: ["rejected", "withdrawn", "skipped"], ends: true },
];
const DIALOG_LABEL: Partial<Record<Stage, string>> = { new: "Baru ketemu", withdrawn: "Gw mundur", skipped: "Lewati" };

function StageDialog({ job, open, onClose }: { job: DialogJob; open: boolean; onClose: () => void }) {
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<Stage | null>(null);
  return (
    <Modal open={open} onClose={onClose} title={`${job.company} sudah sampai mana?`} sub="Pilih tahap yang sekarang" width={460}>
      {STAGE_GROUPS.map((g) => (
        <div key={g.label} role="group" aria-label={g.label} className="border-t border-border py-2 first:border-t-0 first:pt-0 last:pb-0">
          <p aria-hidden className="px-3.5 py-1 text-[13px] leading-[18px] text-muted-foreground">{g.label}</p>
          {g.stages.map((s) => {
            const on = job.stage === s;
            return (
              <button
                key={s}
                type="button"
                disabled={pending}
                aria-current={on ? "true" : undefined}
                onClick={() => {
                  if (on) return onClose();
                  setPicked(s);
                  start(async () => {
                    const failed = reachError(await reach(setJobStage(job.id, s, undefined, job.stage)));
                    // In the task cards: after a refusal the page shows the new stage, which can have no "Ganti tahap" button and so no dialog.
                    if (failed) tell(failed);
                    onClose();
                  });
                }}
                className={`flex min-h-10 w-full items-center justify-between gap-3 rounded-[10px] px-3.5 text-left text-[15px] leading-[21px] disabled:cursor-wait ${on ? "bg-recessed font-semibold" : "font-medium hover:bg-hover"} ${g.ends ? "text-destructive" : ""}`}
              >
                {DIALOG_LABEL[s] ?? STAGE_LABEL[s]}
                {pending && picked === s ? <Loader2 aria-hidden className="size-4 animate-spin" /> : on && <Check aria-hidden className="size-4" />}
              </button>
            );
          })}
        </div>
      ))}
    </Modal>
  );
}

export function StageButton({ job, className = "btn btn-lg" }: { job: DialogJob; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        <ChevronDown aria-hidden className="size-3.5" /> Ganti tahap
      </button>
      <StageDialog job={job} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Ubah info
// ---------------------------------------------------------------------------

/** ISO → the value of a datetime-local input, in this browser's time zone. */
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const TURN = [
  { value: "", label: "Otomatis" },
  { value: "me", label: "Gw" },
  { value: "them", label: "Mereka" },
] as const;

function EditDialog({ job, open, onClose }: { job: DialogJob; open: boolean; onClose: () => void }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const form = `edit-${job.id}`;
  const close = () => {
    setError("");
    onClose();
  };
  const field = (name: keyof DialogJob, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div>
      <label className="label" htmlFor={`${form}-${name}`}>{label}</label>
      <input id={`${form}-${name}`} name={name} defaultValue={String(job[name] ?? "")} placeholder="Belum diisi" className="input" {...props} />
    </div>
  );
  return (
    <Modal
      open={open}
      onClose={close}
      title="Ubah info"
      sub={`${job.title}, ${job.company}`}
      width={620}
      footer={
        <>
          <button type="button" className="btn btn-lg" onClick={close}>Batal</button>
          <button form={form} className="btn btn-primary btn-lg" disabled={pending}>
            {pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Simpan
          </button>
        </>
      }
    >
      <form
        id={form}
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          // Only what was changed here goes out: the CLI, an assistant or another tab may have saved the rest since.
          // React keeps `defaultValue` at the newest saved value, so an untouched field always equals it.
          for (const f of e.currentTarget.elements) {
            if (!(f instanceof HTMLInputElement || f instanceof HTMLTextAreaElement)) continue;
            const untouched = f.type === "radio" ? (f as HTMLInputElement).checked && (f as HTMLInputElement).defaultChecked : f.value === f.defaultValue;
            if (untouched) fd.delete(f.name);
          }
          if (![...fd.keys()].length) return close();
          // The inputs hold this browser's local time; the server only gets UTC.
          for (const f of ["interview_at", "next_action_at"]) {
            const v = String(fd.get(f) ?? "");
            if (v) fd.set(f, new Date(v).toISOString());
          }
          setError("");
          start(async () => {
            const res = await reach(updateJobDetails(job.id, fd));
            if (res.ok) close();
            else setError(res.error);
          });
        }}
      >
        {/* Locked while it saves: the dialog closes after that, with everything typed meanwhile. */}
        <fieldset disabled={pending} className="min-w-0 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-3.5">
            {field("interview_at", "Jadwal interview", { type: "datetime-local", defaultValue: toLocal(job.interview_at) })}
            {field("next_action_at", "Ingetin gw tanggal", { type: "datetime-local", defaultValue: toLocal(job.next_action_at) })}
          </div>
          <fieldset>
            <legend className="label">Giliran siapa?</legend>
            <div className="grid grid-cols-3 gap-2">
              {TURN.map((t) => (
                <label key={t.value} className="flex h-10 cursor-pointer items-center justify-center rounded-[10px] border border-border-strong text-[14px] font-medium has-checked:border-foreground has-checked:bg-recessed has-checked:font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-foreground">
                  <input type="radio" name="waiting_on" value={t.value} defaultChecked={(job.waiting_on ?? "") === t.value} className="sr-only" />
                  {t.label}
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-[13px] leading-[18px] text-muted-foreground">Kalau “Gw”, lamaran ini muncul di Hari ini. Otomatis = TrackJob yang nentuin dari tahap dan tanggalnya.</p>
        </fieldset>
        {field("todo", `Tugas singkat, maksimal ${TODO_MAX} huruf`, { placeholder: "Misalnya: Ikut interview AI" })}
        <div>
          <label className="label" htmlFor={`${form}-note`}>Langkah berikutnya</label>
          <textarea id={`${form}-note`} name="next_action_note" rows={2} defaultValue={job.next_action_note ?? ""} placeholder="Misalnya: tanya hasil interview" className="input" />
        </div>
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-x-3.5">
          {field("contact_name", "Nama kontak")}
          {field("contact_email", "Email kontak", { inputMode: "email" })}
          {field("salary", "Gaji di loker", { placeholder: "Nggak ditulis" })}
          {field("salary_offer", "Gaji yang dibahas")}
        </div>
        {field("url", "Link loker", { type: "url", placeholder: "Tempel link" })}
        <div>
          <label className="label" htmlFor={`${form}-notes`}>Catatan</label>
          <textarea id={`${form}-notes`} name="notes" rows={3} defaultValue={job.notes ?? ""} placeholder="Apa aja yang perlu lo inget" className="input" />
        </div>
        {error && <p role="alert" className="text-[14px] text-destructive">{error}</p>}
        </fieldset>
      </form>
      <ActionButton action={deleteJob.bind(null, job.id)} confirm={DELETE_CONFIRM} className="mt-4 inline-flex min-h-10 items-center gap-1.5 text-[14px] font-medium text-destructive hover:underline">
        <X aria-hidden className="size-3.5" /> Hapus lamaran ini
      </ActionButton>
    </Modal>
  );
}

const DELETE_CONFIRM = "Hapus loker ini beserta CV, pesan, dan riwayatnya? Nggak bisa dibalikin.";

export function EditInfoButton({ job, children = "Ubah", className = "quiet-link" }: { job: DialogJob; children?: ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-label="Ubah info">{children}</button>
      <EditDialog job={job} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

// ---------------------------------------------------------------------------
// "…" menu in the header
// ---------------------------------------------------------------------------

export function JobMenu({ job, className = "btn btn-lg w-10 px-0" }: { job: DialogJob; className?: string }) {
  const [dialog, setDialog] = useState<"stage" | "edit" | null>(null);
  return (
    <Fragment>
      <Popover label="Pilihan lain" className={className} trigger={<Ellipsis aria-hidden className="size-4" />} width="w-60" side="left-0 md:right-0 md:left-auto">
        <button type="button" className={POPOVER_ITEM} onClick={() => setDialog("stage")}><ListChecks aria-hidden className="size-4" /> Ganti tahap</button>
        <button type="button" className={POPOVER_ITEM} onClick={() => setDialog("edit")}><Pencil aria-hidden className="size-4" /> Ubah info</button>
        <ActionButton action={setStar.bind(null, job.id, !job.starred)} pressed={!!job.starred} className={POPOVER_ITEM}>
          <Star aria-hidden className={`size-4 ${job.starred ? "fill-amber-400 text-amber-500" : ""}`} /> {job.starred ? "Batal simpan" : "Simpan"}
        </ActionButton>
        {job.url && <a href={job.url} target="_blank" rel="noreferrer" className={POPOVER_ITEM}><ExternalLink aria-hidden className="size-4" /> Buka iklan aslinya</a>}
        <ActionButton action={deleteJob.bind(null, job.id)} confirm={DELETE_CONFIRM} className={`${POPOVER_ITEM} text-destructive`}><Trash2 aria-hidden className="size-4" /> Hapus</ActionButton>
      </Popover>
      <StageDialog job={job} open={dialog === "stage"} onClose={() => setDialog(null)} />
      <EditDialog job={job} open={dialog === "edit"} onClose={() => setDialog(null)} />
    </Fragment>
  );
}

// ---------------------------------------------------------------------------
// Riwayat: add a note
// ---------------------------------------------------------------------------

export function NoteButton({ jobId }: { jobId: number }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button type="button" className="quiet-link" onClick={() => setOpen(true)} aria-label="Tambah catatan ke riwayat">Tambah</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Tambah ke riwayat" sub="Tanggalnya dicatat otomatis" width={460}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            start(async () => {
              const failed = reachError(await reach(addNote(jobId, fd)));
              setError(failed);
              if (!failed) setOpen(false);
            });
          }}
        >
          <label className="label" htmlFor="job-note">Catatan</label>
          <textarea id="job-note" name="note" disabled={pending} required rows={3} className="input" placeholder="Misalnya: HR nelpon, minta portfolio" />
          {error && <p role="alert" className="mt-2 text-[14px] text-destructive">{error}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" className="btn btn-lg" onClick={() => setOpen(false)}>Batal</button>
            <button className="btn btn-primary btn-lg" disabled={pending}>{pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Simpan</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/** A button that opens a dialog around server-rendered content, e.g. "Tambah orang". */
export function DialogButton({ button, className = "btn", title, sub, children, label }: { button: ReactNode; className?: string; title: string; sub?: string; children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-label={label} onClick={() => setOpen(true)}>{button}</button>
      {/* A saved TaskForm closes the dialog: the page re-renders with the new content behind it. */}
      <Modal open={open} onClose={() => setOpen(false)} title={title} sub={sub}>
        {children}
      </Modal>
    </>
  );
}
