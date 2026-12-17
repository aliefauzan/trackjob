"use client";

import { useState, useTransition } from "react";
import { markApplied } from "@/app/actions";

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** "I applied myself": asks once for what was sent, then moves the job to Applied. Every field is optional. */
export function AppliedForm({ jobId, followUpDays, cvUrl, cvLabel }: { jobId: number; followUpDays: number; cvUrl: string | null; cvLabel: string | null }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        I applied myself
      </button>
    );
  }
  return (
    <form
      className="w-full space-y-3 rounded-lg border border-border bg-card p-3"
      // onSubmit, not action: a form action clears what you typed when the server rejects it.
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setError("");
        start(async () => {
          const res = await markApplied(jobId, fd);
          if (!res.ok) setError(res.error);
        });
      }}
    >
      <div className="text-xs text-muted-foreground">What did you send? All optional, but it saves you from asking later which CV and which number went out.</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label" htmlFor={`applied-on-${jobId}`}>Applied on</label>
          <input id={`applied-on-${jobId}`} name="applied_on" type="date" className="input" defaultValue={today()} max={today()} />
        </div>
        <div>
          <label className="label" htmlFor={`follow-up-${jobId}`}>Follow up after (working days, 0 = no reminder)</label>
          <input id={`follow-up-${jobId}`} name="follow_up_days" type="number" min={0} max={60} className="input" defaultValue={followUpDays} />
        </div>
        <div>
          <label className="label" htmlFor={`cv-url-${jobId}`}>CV sent (link or Docs tab id)</label>
          <input id={`cv-url-${jobId}`} name="cv_doc_url" className="input" placeholder="https://docs.google.com/… or t.abc123" defaultValue={cvUrl ?? ""} />
        </div>
        <div>
          <label className="label" htmlFor={`cv-label-${jobId}`}>CV name</label>
          <input id={`cv-label-${jobId}`} name="cv_doc_label" className="input" placeholder="CV - Acme Backend" defaultValue={cvLabel ?? ""} />
        </div>
        <div className="sm:col-span-2">
          <label className="label" htmlFor={`salary-${jobId}`}>Salary you entered</label>
          <input id={`salary-${jobId}`} name="salary_asked" className="input" placeholder="e.g. IDR 12,000,000 / month" />
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Mark as applied"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
