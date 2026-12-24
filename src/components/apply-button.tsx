"use client";

import { Asterisk, Check, Copy, ExternalLink, Loader2, Orbit, SquareTerminal } from "lucide-react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { useEffect, useId, useState, useTransition, type ReactNode } from "react";
import { markApplied } from "@/app/actions";
import { applyOptions, openForm, sentDefaults, type SentDefaults } from "@/app/lamaran/actions";
import { applyCommand, ASSISTANT_LABEL } from "@/lib/apply-rules";
import type { ApplyRun } from "@/lib/types";
import { addWorkingDays } from "@/lib/working-days";
import { TaskButton } from "./client";
import { Modal, Toggle } from "./modal";

export interface ApplyJob {
  id: number;
  title: string;
  company: string;
  score: number | null;
}

type Assistant = ApplyRun["assistant"];
const ASSISTANTS = Object.keys(ASSISTANT_LABEL) as Assistant[];
const ICON = {
  claude: { Icon: Asterisk, box: "bg-[#d97757] text-white" },
  codex: { Icon: SquareTerminal, box: "border border-border bg-card text-foreground" },
  antigravity: { Icon: Orbit, box: "border border-border bg-card text-[#3b6cf6]" },
} as const;

export function AssistantIcon({ id, size = 36 }: { id: Assistant; size?: number }) {
  const { Icon, box } = ICON[id];
  return (
    <span aria-hidden className={`inline-flex shrink-0 items-center justify-center ${box}`} style={{ width: size, height: size, borderRadius: size * 0.26 }}>
      <Icon style={{ width: size * 0.62, height: size * 0.62 }} strokeWidth={2} />
    </span>
  );
}

/** For a server action that did not come back: no connection, or the server or database is down. */
export const NOT_SAVED = "Nggak kesimpan. TrackJob atau database-nya lagi nggak bisa dihubungi. Coba lagi.";

const REMEMBER = "trackjob:assistant";
function rememberedAssistant(): Assistant | null {
  try {
    const v = localStorage.getItem(REMEMBER);
    return ASSISTANTS.includes(v as Assistant) ? (v as Assistant) : null;
  } catch {
    return null;
  }
}

/** One line of text with a copy button. */
export function CopyLine({ text }: { text: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[10px] bg-muted py-2.5 pr-2.5 pl-4">
      <code className="min-w-0 flex-1 font-sans text-[14px] leading-5 [overflow-wrap:anywhere] select-all">{text}</code>
      <button
        type="button"
        className="btn"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setState("done");
          } catch {
            setState("failed");
          }
          setTimeout(() => setState("idle"), 2000);
        }}
      >
        {state === "done" ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
        <span aria-live="polite">{state === "done" ? "Tersalin" : state === "failed" ? "Salin manual ya" : "Salin"}</span>
      </button>
    </div>
  );
}

function Numbered({ n, title, children }: { n: number; title: string; children?: ReactNode }) {
  return (
    <li className="flex gap-3.5">
      <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-recessed text-[13px] font-semibold text-[#45413f]">{n}</span>
      <div className="min-w-0 flex-1 pt-1">
        <p className="text-[15px] leading-5 font-semibold">{title}</p>
        {children}
      </div>
    </li>
  );
}

/** "Lamar": hands the job to the assistant. TrackJob cannot start one, so the user pastes the command. */
export function ApplyButton({ job, className = "btn btn-primary" }: { job: ApplyJob; className?: string }) {
  const [open, setOpen] = useState(false);
  /** What was clicked here, now or an earlier time. Until then: the assistant from the settings. */
  const [chosen, setAssistant] = useState<Assistant | null>(null);
  const [options, setOptions] = useState<Awaited<ReturnType<typeof applyOptions>> | null>(null);
  const [, start] = useTransition();
  const group = useId();
  const assistant = chosen ?? options?.assistant ?? "claude";
  const name = ASSISTANT_LABEL[assistant];

  const show = () => {
    setAssistant(rememberedAssistant());
    setOpen(true);
    // Without an answer the dialog still works: only the extras stay away.
    start(async () => setOptions(await applyOptions(job.id).catch(() => null)));
  };
  const choose = (id: Assistant) => {
    setAssistant(id);
    try {
      localStorage.setItem(REMEMBER, id);
    } catch {
      /* storage blocked: the choice holds until the page closes */
    }
  };

  return (
    <>
      <button type="button" className={className} onClick={show} aria-haspopup="dialog" aria-label={`Lamar ${job.title} di ${job.company}`}>
        Lamar
      </button>
      {/* Mounted on open: a page has dozens of these buttons, and a closed <dialog> may not sit in a <p>. */}
      {open && <Modal
        open
        onClose={() => setOpen(false)}
        width={560}
        title={`Lamar ke ${job.company}`}
        sub={job.score == null ? job.title : `${job.title}, ${job.score}% cocok`}
        footer={
          <>
            <button type="button" className="btn btn-lg" onClick={() => setOpen(false)}>Batal</button>
            <Link href={`/lamaran/kirim?job=${job.id}`} className="btn btn-lg btn-primary" onClick={() => setOpen(false)}>Sudah gw tempel</Link>
          </>
        }
      >
        {options?.running && (
          <p className="mb-4 rounded-[10px] bg-tone-blue px-4 py-3 text-[14px] leading-5 text-info">
            Loker ini sudah dikerjain {ASSISTANT_LABEL[options.running]}. <Link href={`/lamaran/kirim?job=${job.id}`} className="font-semibold underline underline-offset-3">Lihat prosesnya</Link>
          </p>
        )}
        <fieldset>
          <legend className="sr-only">Pilih asisten</legend>
          <div className="grid grid-cols-3 gap-2.5">
            {ASSISTANTS.map((id) => (
              <label key={id} className="flex cursor-pointer flex-col items-center gap-2 rounded-[14px] border border-border-strong px-2 py-3.5 text-center text-[14px] leading-5 font-medium hover:bg-muted has-checked:border-foreground has-checked:font-semibold has-checked:shadow-[inset_0_0_0_1px_var(--foreground)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary">
                <input type="radio" name={group} value={id} checked={assistant === id} onChange={() => choose(id)} className="sr-only" />
                <AssistantIcon id={id} />
                {ASSISTANT_LABEL[id]}
              </label>
            ))}
          </div>
        </fieldset>
        <ol className="mt-5 space-y-5">
          <Numbered n={1} title={`Buka ${name} di folder TrackJob`} />
          <Numbered n={2} title="Tempel perintah ini">
            <div className="mt-2"><CopyLine text={applyCommand(job.id)} /></div>
          </Numbered>
          <Numbered n={3} title="Tunggu di sini">
            <p className="mt-0.5 text-[14px] leading-5 text-muted-foreground">Langkahnya kelihatan di TrackJob, juga kalau asisten butuh lo. Yang klik kirim tetap lo.</p>
          </Numbered>
        </ol>
        {options?.cvHome === "pdf" && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <p className="min-w-0 flex-1 basis-48 text-[14px] leading-5 text-muted-foreground">Mau isi form sendiri? TrackJob bisa bikinin CV dan suratnya aja.</p>
            <TaskButton type="tailor" payload={{ jobId: job.id }} label={`Siapin CV buat ${job.title} di ${job.company}`}>Siapin CV aja</TaskButton>
          </div>
        )}
      </Modal>}
    </>
  );
}

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Asks once for what was sent, then moves the job to Nunggu balasan. Everything is optional. Mount it to open it. */
export function SentDialog({ job, onClose }: { job: ApplyJob; onClose: () => void }) {
  const [defaults, setDefaults] = useState<SentDefaults | null>(null);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    let gone = false;
    sentDefaults(job.id).then((d) => !gone && (d ? setDefaults(d) : setFailed("Loker ini sudah dihapus.")), () => !gone && setFailed("TrackJob nggak bisa dihubungi. Tutup, lalu coba lagi."));
    return () => {
      gone = true;
    };
  }, [job.id]);
  return (
    <Modal open onClose={onClose} title={`Lamaran ${job.company} sudah terkirim?`} sub="Catat ini biar lo inget kalau dipanggil">
      {defaults ? <SentForm job={job} defaults={defaults} onClose={onClose} /> : (
        <p role="status" className="py-8 text-center text-[14px] text-muted-foreground">{failed || "Sebentar…"}</p>
      )}
    </Modal>
  );
}

function SentForm({ job, defaults, onClose }: { job: ApplyJob; defaults: SentDefaults; onClose: () => void }) {
  const id = useId();
  const [remind, setRemind] = useState(true);
  const [today] = useState(() => localDay(new Date()));
  const [date, setDate] = useState(today);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const sent = date ? new Date(`${date}T12:00:00`) : new Date();
  const followAt = addWorkingDays(Number.isNaN(sent.getTime()) ? new Date() : sent, defaults.followUpDays);
  const followUp = followAt.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: followAt.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
  return (
    <form
      // onSubmit, not action: a form action clears what was typed when the server refuses it.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        data.set("follow_up_days", String(remind ? defaults.followUpDays : 0));
        setError("");
        start(async () => {
          try {
            const res = await markApplied(job.id, data);
            if (res.ok) onClose();
            else setError(res.error);
          } catch (e) {
            unstable_rethrow(e);
            setError(NOT_SAVED);
          }
        });
      }}
    >
      {/* Locked while it saves: the dialog closes after that, with everything typed meanwhile. */}
      <fieldset disabled={pending} className="min-w-0 space-y-5">
        <div>
          <label className="label" htmlFor={`${id}-label`}>CV yang dikirim</label>
          <input id={`${id}-label`} name="cv_doc_label" className="input" placeholder={defaults.pdf ? "PDF dari TrackJob" : "Nama CV"} defaultValue={defaults.cvLabel} />
        </div>
        <div>
          <label className="label" htmlFor={`${id}-url`}>Link CV di Google Docs</label>
          <input id={`${id}-url`} name="cv_doc_url" className="input" placeholder="https://docs.google.com/… atau id tab" defaultValue={defaults.cvUrl} aria-describedby={defaults.pdf ? `${id}-pdf` : undefined} />
          {defaults.pdf && !defaults.cvUrl && <p id={`${id}-pdf`} className="mt-1.5 text-[13px] leading-[18px] text-muted-foreground">Kosongin kalau yang lo kirim PDF dari TrackJob. PDF-nya sudah tersimpan di lamaran ini.</p>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor={`${id}-salary`}>Gaji yang diisi di form</label>
            <input id={`${id}-salary`} name="salary_asked" className="input" placeholder="Nggak ditanya" defaultValue={defaults.salary} maxLength={80} />
          </div>
          <div>
            <label className="label" htmlFor={`${id}-date`}>Tanggal kirim</label>
            <input id={`${id}-date`} name="applied_on" type="date" className="input" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          </div>
        </div>
        <div className="flex items-center justify-between gap-4 rounded-[14px] bg-muted px-4 py-3.5">
          <div>
            <p className="text-[15px] leading-[21px] font-semibold">Ingetin follow-up</p>
            <p className="text-[14px] leading-5 text-muted-foreground">{remind ? `${defaults.followUpDays} hari kerja setelah kirim, ${followUp}. ${defaults.hasContact ? "Munculnya di Hari ini" : "Munculnya di Hari ini kalau ada kontaknya, isi di tab Kontak"}` : "Nggak diingetin"}</p>
          </div>
          <Toggle on={remind} onChange={setRemind} label="Ingetin follow-up" />
        </div>
        {error && <p role="alert" className="text-[14px] text-destructive">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-lg" onClick={onClose}>Batal</button>
          <button type="submit" className="btn btn-lg btn-primary" disabled={pending}>
            {pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />}
            Tandai terkirim
          </button>
        </div>
      </fieldset>
    </form>
  );
}

/** "Sudah gw kirim": records the CV, salary and date, then moves the job to Nunggu balasan. */
export function MarkSentButton({ job, className = "btn", label = "Sudah gw kirim" }: { job: ApplyJob; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-haspopup="dialog" aria-label={`${label}: ${job.title} di ${job.company}`}>
        <Check aria-hidden className="size-3.5" /> {label}
      </button>
      {open && <SentDialog job={job} onClose={() => setOpen(false)} />}
    </>
  );
}

/** "Buka di Chrome": brings the tab the assistant filled in to the front. */
export function OpenFormButton({ url, className = "btn" }: { url: string; className?: string }) {
  const [pending, start] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);
  return (
    <span className="inline-flex max-w-full flex-col items-start gap-1.5">
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={() => {
          setProblem(null);
          setOpened(false);
          start(async () => {
            try {
              const res = await openForm(url);
              if (res.ok) setOpened(true);
              else setProblem(res.message);
            } catch (e) {
              unstable_rethrow(e);
              setProblem("TrackJob lagi nggak bisa dihubungi. Cari tab form-nya langsung di Chrome.");
            }
          });
        }}
      >
        {pending ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <ExternalLink aria-hidden className="size-3.5" />}
        Buka di Chrome
      </button>
      <span role="status" className="max-w-sm text-[13px] leading-[18px] text-muted-foreground empty:hidden">
        {opened && <span className="sr-only">Tab form-nya sudah di depan.</span>}
        {problem && (
          <>
            {problem}{" "}
            <a href={url} target="_blank" rel="noreferrer" className="link">Buka form baru yang masih kosong</a>
          </>
        )}
      </span>
    </span>
  );
}
