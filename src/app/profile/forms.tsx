"use client";

import { Loader2, RefreshCw, Upload } from "lucide-react";
import { useState, useTransition } from "react";
import { saveConfig, syncCvFromDocs, uploadCv } from "@/app/actions";
import type { ApplicantConfig } from "@/lib/config";

/** Pull the master CV from the data file behind the CV Google Doc. */
export function SyncFromDocs({ primary }: { primary: boolean }) {
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        className={`btn ${primary ? "btn-primary" : ""}`}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await syncCvFromDocs();
            setMsg(res.ok ? { ok: true, text: `Synced: ${res.summary}.` } : { ok: false, text: res.error });
          })
        }
      >
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />} Sync from CV docs
      </button>
      <span role="status" className={`text-xs ${msg?.ok ? "text-emerald-700" : "text-red-700"}`}>{msg?.text}</span>
    </div>
  );
}

export function CvUpload({ parsing }: { parsing: boolean }) {
  const [mode, setMode] = useState<"pdf" | "link" | "text">("pdf");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  if (parsing) {
    return (
      <div className="flex items-center gap-2 text-sm text-zinc-600">
        <Loader2 className="size-4 animate-spin" /> Reading your CV with your AI assistant… this page refreshes when it&apos;s done (≈1 min).
      </div>
    );
  }

  return (
    <form
      action={(fd) =>
        start(async () => {
          const res = await uploadCv(fd);
          setMsg(res.ok ? { ok: true, text: "Queued — your AI assistant is structuring your CV." } : { ok: false, text: res.error });
        })
      }
      className="space-y-3"
    >
      <div className="flex gap-1 rounded-lg bg-zinc-100 p-1 text-xs w-fit">
        <button type="button" aria-pressed={mode === "pdf"} onClick={() => setMode("pdf")} className={`rounded-md px-2.5 py-1 ${mode === "pdf" ? "bg-white font-medium shadow-xs" : ""}`}>
          Upload file
        </button>
        <button type="button" aria-pressed={mode === "link"} onClick={() => setMode("link")} className={`rounded-md px-2.5 py-1 ${mode === "link" ? "bg-white font-medium shadow-xs" : ""}`}>
          Google Docs link
        </button>
        <button type="button" aria-pressed={mode === "text"} onClick={() => setMode("text")} className={`rounded-md px-2.5 py-1 ${mode === "text" ? "bg-white font-medium shadow-xs" : ""}`}>
          Paste text
        </button>
      </div>
      {mode === "pdf" ? (
        <input type="file" aria-label="CV file (PDF, Word or text)" name="file" accept=".pdf,.docx,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-900 file:px-3 file:py-1.5 file:text-sm file:text-white" />
      ) : mode === "link" ? (
        <div>
          <input type="url" aria-label="Google Docs link" name="link" className="input" placeholder="https://docs.google.com/document/d/…/edit?tab=t.…" />
          <p className="mt-1 text-xs text-zinc-500">
            Share the Doc as &quot;Anyone with the link&quot; (Viewer) first. If the Doc has several tabs, open the tab with your CV and copy the address from the browser.
          </p>
        </div>
      ) : (
        <textarea name="text" rows={10} className="input font-mono text-xs" placeholder="Paste your full CV / LinkedIn profile text here" />
      )}
      <div className="flex items-center gap-3">
        <button className="btn" disabled={pending}>
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />} Import CV
        </button>
        <span role="status" className={`text-xs ${msg?.ok ? "text-emerald-700" : "text-red-700"}`}>{msg?.text}</span>
      </div>
    </form>
  );
}

type TextKey = { [K in keyof ApplicantConfig]: ApplicantConfig[K] extends string ? K : never }[keyof ApplicantConfig];

const FIELDS: { key: TextKey; label: string; placeholder?: string; type?: string; autoComplete?: string }[] = [
  { key: "fullName", label: "Full name", autoComplete: "name" },
  { key: "email", label: "Email", type: "email", autoComplete: "email" },
  { key: "phone", label: "Phone", placeholder: "e.g. +62 812…", type: "tel", autoComplete: "tel" },
  { key: "city", label: "City you live in now", placeholder: "e.g. Jakarta", autoComplete: "address-level2" },
  { key: "linkedinUrl", label: "LinkedIn URL", type: "url", autoComplete: "url" },
  { key: "githubUrl", label: "GitHub URL", type: "url" },
  { key: "portfolioUrl", label: "Portfolio / website", type: "url" },
  { key: "yearsOfExperience", label: "Total years of experience", placeholder: "e.g. 3" },
  { key: "expectedSalary", label: "Expected salary (for forms)", placeholder: "e.g. 15000000" },
  { key: "noticePeriod", label: "Notice period", placeholder: "e.g. 1 month" },
  { key: "availableFrom", label: "Can start", placeholder: "e.g. Immediately / January 2027" },
  { key: "englishLevel", label: "English level", placeholder: "e.g. Professional working proficiency" },
];

export function ApplicantForm({ initial }: { initial: ApplicantConfig }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      action={(fd) =>
        start(async () => {
          const value = {
            ...Object.fromEntries(FIELDS.map((f) => [f.key, String(fd.get(f.key) ?? "").trim()])),
            willingToRelocate: fd.get("willingToRelocate") === "on",
            preferredLocations: String(fd.get("preferredLocations") ?? "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          };
          const res = await saveConfig("applicant", value);
          setMsg(res.ok ? "Saved." : res.error);
        })
      }
      className="space-y-3"
    >
      {FIELDS.map((f) => (
        <div key={f.key}>
          <label className="label" htmlFor={`applicant-${f.key}`}>{f.label}</label>
          <input id={`applicant-${f.key}`} name={f.key} type={f.type} autoComplete={f.autoComplete} defaultValue={initial[f.key]} placeholder={f.placeholder} className="input placeholder:text-zinc-400" />
        </div>
      ))}
      <div>
        <label className="label" htmlFor="applicant-preferredLocations">Other places you&apos;d happily work (comma-separated)</label>
        <input id="applicant-preferredLocations" name="preferredLocations" defaultValue={initial.preferredLocations.join(", ")} placeholder="e.g. Bali, Bandung, Singapore" className="input placeholder:text-zinc-400" />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="willingToRelocate" defaultChecked={initial.willingToRelocate} className="mt-0.5" />
        <span>
          Willing to relocate for an onsite role
          <span className="block text-xs text-zinc-500">
            Scoring then stops treating onsite roles in other cities as a gap. These facts override what your CV / portfolio implies (e.g. an old city).
          </span>
        </span>
      </label>
      <div className="flex items-center gap-3">
        <button className="btn btn-primary" disabled={pending}>
          Save applicant details
        </button>
        <span role="status" className="text-xs text-zinc-500">{msg}</span>
      </div>
    </form>
  );
}
