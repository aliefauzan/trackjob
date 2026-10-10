"use client";

import { Loader2, Upload } from "lucide-react";
import { useState, useTransition } from "react";
import { saveConfig, uploadCv } from "@/app/actions";
import type { ApplicantConfig } from "@/lib/config";

export function CvUpload({ parsing }: { parsing: boolean }) {
  const [mode, setMode] = useState<"pdf" | "text">("pdf");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  if (parsing) {
    return (
      <div className="flex items-center gap-2 text-sm text-zinc-600">
        <Loader2 className="size-4 animate-spin" /> Reading your CV with Claude… this page refreshes when it&apos;s done (≈1 min).
      </div>
    );
  }

  return (
    <form
      action={(fd) =>
        start(async () => {
          const res = await uploadCv(fd);
          setMsg(res.ok ? { ok: true, text: "Queued — Claude is structuring your CV." } : { ok: false, text: res.error });
        })
      }
      className="space-y-3"
    >
      <div className="flex gap-1 rounded-lg bg-zinc-100 p-1 text-xs w-fit">
        <button type="button" onClick={() => setMode("pdf")} className={`rounded-md px-2.5 py-1 ${mode === "pdf" ? "bg-white font-medium shadow-xs" : ""}`}>
          Upload PDF
        </button>
        <button type="button" onClick={() => setMode("text")} className={`rounded-md px-2.5 py-1 ${mode === "text" ? "bg-white font-medium shadow-xs" : ""}`}>
          Paste text
        </button>
      </div>
      {mode === "pdf" ? (
        <input type="file" name="file" accept="application/pdf" className="block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-900 file:px-3 file:py-1.5 file:text-sm file:text-white" />
      ) : (
        <textarea name="text" rows={10} className="input font-mono text-xs" placeholder="Paste your full CV / LinkedIn profile text here" />
      )}
      <div className="flex items-center gap-3">
        <button className="btn btn-primary" disabled={pending}>
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />} Import CV
        </button>
        {msg && <span className={`text-xs ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</span>}
      </div>
    </form>
  );
}

type TextKey = { [K in keyof ApplicantConfig]: ApplicantConfig[K] extends string ? K : never }[keyof ApplicantConfig];

const FIELDS: { key: TextKey; label: string; placeholder?: string }[] = [
  { key: "fullName", label: "Full name" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone", placeholder: "+62 812…" },
  { key: "city", label: "City you live in now", placeholder: "Jakarta" },
  { key: "linkedinUrl", label: "LinkedIn URL" },
  { key: "githubUrl", label: "GitHub URL" },
  { key: "portfolioUrl", label: "Portfolio / website" },
  { key: "yearsOfExperience", label: "Total years of experience", placeholder: "3" },
  { key: "expectedSalary", label: "Expected salary (for forms)", placeholder: "15000000" },
  { key: "noticePeriod", label: "Notice period", placeholder: "1 month" },
  { key: "availableFrom", label: "Can start", placeholder: "Immediately / January 2027" },
  { key: "englishLevel", label: "English level", placeholder: "Professional working proficiency" },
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
          <label className="label">{f.label}</label>
          <input name={f.key} defaultValue={initial[f.key]} placeholder={f.placeholder} className="input" />
        </div>
      ))}
      <div>
        <label className="label">Other places you&apos;d happily work (comma-separated)</label>
        <input name="preferredLocations" defaultValue={initial.preferredLocations.join(", ")} placeholder="Bali, Bandung, Singapore" className="input" />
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
          Save
        </button>
        {msg && <span className="text-xs text-zinc-500">{msg}</span>}
      </div>
    </form>
  );
}
