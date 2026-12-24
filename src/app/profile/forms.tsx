"use client";

import { Loader2, RefreshCw, Upload } from "lucide-react";
import { useState, useTransition } from "react";
import { saveCvDocHome, syncCvFromDocs, uploadCv } from "@/app/actions";

const OFFLINE = { ok: false as const, error: "TrackJob nggak bisa dihubungi" };

type Msg = { ok: boolean; text: string } | null;

function Status({ msg }: { msg: Msg }) {
  return <span role="status" className={`text-[14px] leading-5 empty:-ml-3 ${msg?.ok ? "text-success" : "text-destructive"}`}>{msg?.text}</span>;
}

/** Pull the master CV from the data file behind the CV Google Doc. */
export function SyncFromDocs() {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="btn"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await syncCvFromDocs().catch(() => OFFLINE);
            setMsg(res.ok ? { ok: true, text: "Sudah disamain" } : { ok: false, text: `Gagal: ${res.error}` });
          })
        }
      >
        {pending ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <RefreshCw aria-hidden className="size-3.5" />} Samain sama Google Docs
      </button>
      <Status msg={msg} />
    </div>
  );
}

const MODES = [
  { key: "pdf", label: "File" },
  { key: "link", label: "Link Google Docs" },
  { key: "text", label: "Tempel teks" },
] as const;

export function CvUpload({ parsing }: { parsing: boolean }) {
  const [mode, setMode] = useState<(typeof MODES)[number]["key"]>("pdf");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();

  if (parsing) {
    return (
      <p role="status" className="flex items-center gap-2 text-[14px] leading-5 text-muted-foreground">
        <Loader2 aria-hidden className="size-4 animate-spin" /> AI lagi baca CV lo, sekitar 1 menit. Halaman ini berubah sendiri kalau sudah selesai.
      </p>
    );
  }

  return (
    <form
      action={(fd) =>
        start(async () => {
          const res = await uploadCv(fd).catch(() => OFFLINE);
          setMsg(res.ok ? { ok: true, text: "Sudah masuk antrean, AI bakal nyusun CV lo" } : { ok: false, text: `Gagal: ${res.error}` });
        })
      }
      className="space-y-3.5"
    >
      <div className="tabs" role="group" aria-label="Ambil CV dari mana">
        {MODES.map((m) => (
          <button key={m.key} type="button" aria-pressed={mode === m.key} onClick={() => setMode(m.key)} className="max-md:min-h-10">{m.label}</button>
        ))}
      </div>
      {mode === "pdf" ? (
        <div>
          <label className="label" htmlFor="cv-file">PDF, Word, atau teks</label>
          <input id="cv-file" type="file" name="file" accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" className="block w-full text-[14px] file:mr-3 file:h-10 file:rounded-full file:border file:border-solid file:border-border-strong file:bg-card file:px-4 file:text-[13px] file:font-medium" />
        </div>
      ) : mode === "link" ? (
        <div>
          <label className="label" htmlFor="cv-link">Link Google Docs</label>
          <input id="cv-link" type="text" inputMode="url" name="link" className="input" placeholder="https://docs.google.com/document/d/…/edit?tab=t.…" />
          <p className="mt-1.5 text-[13px] leading-[18px] text-muted-foreground">Buka dulu aksesnya jadi &quot;Siapa saja yang punya link&quot;. Kalau tab-nya banyak, buka tab CV lo lalu salin alamat dari browser.</p>
        </div>
      ) : (
        <div>
          <label className="label" htmlFor="cv-text">Isi CV atau profil LinkedIn lo</label>
          <textarea id="cv-text" name="text" rows={10} className="input" placeholder="Tempel semuanya di sini" />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn btn-primary" disabled={pending}>
          {pending ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Upload aria-hidden className="size-3.5" />} Ambil CV
        </button>
        <Status msg={msg} />
      </div>
    </form>
  );
}

/** Tell TrackJob which Google Doc holds the CVs. The assistant adds one tab per application there. */
export function CvDocLinkForm() {
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="mt-4 flex flex-wrap items-end gap-3"
      action={(fd) =>
        start(async () => {
          const res = await saveCvDocHome(String(fd.get("doc") ?? "")).catch(() => OFFLINE);
          setMsg(res.ok ? { ok: true, text: "Tersimpan" } : { ok: false, text: res.error });
        })
      }
    >
      <div className="min-w-[min(100%,18rem)] flex-1">
        <label className="label" htmlFor="cv-doc-home">Link Google Docs</label>
        <input id="cv-doc-home" name="doc" type="text" inputMode="url" required className="input" placeholder="https://docs.google.com/document/d/…/edit?tab=t.…" />
      </div>
      <button className="btn btn-primary" disabled={pending}>
        {pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Simpan
      </button>
      <span className="basis-full empty:hidden"><Status msg={msg} /></span>
    </form>
  );
}
