"use client";

import Link from "next/link";

export interface ApplyJob {
  id: number;
  title: string;
  company: string;
  score: number | null;
}

/** "Lamar": hands the job to the assistant. */
export function ApplyButton({ job, className = "btn btn-primary" }: { job: ApplyJob; className?: string }) {
  return <Link href={`/jobs/${job.id}`} className={className} aria-label={`Lamar ${job.title} di ${job.company}`}>Lamar</Link>;
}

/** "Sudah gw kirim": records the CV, salary and date, then moves the job to Nunggu balasan. */
export function MarkSentButton({ job, className = "btn" }: { job: ApplyJob; className?: string }) {
  return <Link href={`/jobs/${job.id}`} className={className} aria-label={`Tandai terkirim: ${job.title} di ${job.company}`}>Sudah gw kirim</Link>;
}

/** "Buka di Chrome": brings the tab the assistant filled in to the front. */
export function OpenFormButton({ url, className = "btn" }: { url: string; className?: string }) {
  return <a href={url} target="_blank" rel="noreferrer" className={className}>Buka di Chrome</a>;
}
