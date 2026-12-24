"use client";

import { ExternalLink, FileText, Link2, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { setCvDoc } from "@/app/actions";
import { reach } from "./offline";

/** The CV actually sent for a job: a tab in the CV Google Doc. Link it here so Lamaran can open the right one. */
export function CvDocForm({ jobId, url, label, docUrl }: { jobId: number; url: string | null; label: string | null; docUrl: string }) {
  const [editing, setEditing] = useState(!url);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  if (url && !editing) {
    return (
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-3">
        <span aria-hidden className="flex size-[38px] shrink-0 items-center justify-center rounded-[10px] border border-border"><FileText className="size-[18px]" strokeWidth={1.8} /></span>
        <p className="min-w-[min(100%,12rem)] flex-1 text-[15px] leading-[21px] font-semibold [overflow-wrap:anywhere]">{label || "Tab CV"}</p>
        <button type="button" className="btn" onClick={() => setEditing(true)}>
          <Link2 aria-hidden className="size-3.5" /> Ganti tab
        </button>
        <a href={url} target="_blank" rel="noreferrer" className="btn btn-primary">
          <ExternalLink aria-hidden className="size-3.5" /> Buka di Google Docs
        </a>
        <span role="status" className="sr-only">{msg?.ok ? msg.text : ""}</span>
      </div>
    );
  }

  return (
    <form
      // onSubmit, not action: a form action clears what you typed when the server rejects it.
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const res = await reach(setCvDoc(jobId, fd));
          if (res.ok) {
            setMsg({ ok: true, text: "Tersimpan." });
            setEditing(false);
          } else setMsg({ ok: false, text: res.error });
        });
      }}
    >
      {/* Locked while it saves: the form closes after that, with everything typed meanwhile. */}
      <fieldset disabled={pending} className="min-w-0 space-y-3">
        <p className="text-[14px] leading-5 text-muted-foreground">
          Tempel link tab CV yang lo kirim dari{" "}
          {docUrl ? <a href={docUrl} target="_blank" rel="noreferrer" className="link">Google Docs CV lo</a> : "Google Docs CV lo"}, biar gampang dicari lagi.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`cv-doc-url-${jobId}`} className="label">Link tab CV</label>
            <input id={`cv-doc-url-${jobId}`} name="cv_doc_url" type="text" inputMode="url" defaultValue={url ?? ""} placeholder="https://docs.google.com/…?tab=t.…" className="input" />
          </div>
          <div>
            <label htmlFor={`cv-doc-label-${jobId}`} className="label">Nama tab</label>
            <input id={`cv-doc-label-${jobId}`} name="cv_doc_label" defaultValue={label ?? ""} placeholder="Misalnya CV - Acme Backend" className="input" />
          </div>
        </div>
        {msg && !msg.ok && <p role="alert" className="text-[14px] text-destructive">{msg.text}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {url && <button type="button" className="btn" onClick={() => setEditing(false)}>Batal</button>}
          <button className="btn btn-primary" disabled={pending}>
            {pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Simpan link
          </button>
        </div>
      </fieldset>
    </form>
  );
}
