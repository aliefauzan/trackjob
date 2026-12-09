"use client";

import { ExternalLink, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { setCvDoc } from "@/app/actions";

/** The CV actually sent for a job: a tab in the CV Google Doc. Link it here so Apply and Track can open it. */
export function CvDocForm({ jobId, url, label, docUrl }: { jobId: number; url: string | null; label: string | null; docUrl: string }) {
  const [editing, setEditing] = useState(!url);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  if (url && !editing) {
    return (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span>
          CV sent: <strong>{label || "CV tab"}</strong>
        </span>
        <a href={url} target="_blank" rel="noreferrer" className="btn btn-sm btn-primary">
          <ExternalLink aria-hidden className="size-3" /> Open in Google Docs
        </a>
        <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditing(true)}>
          Change
        </button>
        <span role="status" className="text-xs text-emerald-700">{msg?.ok ? msg.text : ""}</span>
      </div>
    );
  }

  return (
    <form
      action={(fd) =>
        start(async () => {
          const res = await setCvDoc(jobId, fd);
          if (res.ok) {
            setMsg({ ok: true, text: "Saved." });
            setEditing(false);
          } else setMsg({ ok: false, text: res.error });
        })
      }
      className="space-y-2"
    >
      <p className="text-[13px] text-muted-foreground">
        The CV you send lives as a tab in your{" "}
        {docUrl ? (
          <a href={docUrl} target="_blank" rel="noreferrer" className="link">
            CV Google Doc
          </a>
        ) : (
          "CV Google Doc"
        )}
        . Paste that tab&apos;s link (or its id, like t.ur9lqrsawbby) so Apply and Track open the right CV.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 flex-1 basis-64">
          <label htmlFor={`cv-doc-url-${jobId}`} className="label">
            CV tab link
          </label>
          <input id={`cv-doc-url-${jobId}`} name="cv_doc_url" type="text" inputMode="url" defaultValue={url ?? ""} placeholder="https://docs.google.com/document/d/…?tab=t.…" className="input" />
        </div>
        <div className="min-w-0 basis-56">
          <label htmlFor={`cv-doc-label-${jobId}`} className="label">
            Tab name
          </label>
          <input id={`cv-doc-label-${jobId}`} name="cv_doc_label" defaultValue={label ?? ""} placeholder="e.g. CV - NGH AI Automation" className="input" />
        </div>
        <button className="btn btn-primary" disabled={pending}>
          {pending && <Loader2 className="size-3.5 animate-spin" />} Save CV link
        </button>
        {url && (
          <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
            Cancel
          </button>
        )}
      </div>
      <span role="status" className={`text-xs ${msg?.ok ? "text-emerald-700" : "text-red-700"}`}>{msg?.text}</span>
    </form>
  );
}
