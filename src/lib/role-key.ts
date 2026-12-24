import type { JobRow } from "./types";

/** Same role at the same company, ignoring "PT", "Limited", punctuation and case. */
export function roleKey(job: Pick<JobRow, "title" | "company">) {
  const company = job.company.toLowerCase().replace(/\b(pt|tbk|ltd|limited|inc|llc|corp|co)\b\.?/g, "").replace(/[^\p{L}\p{N}]+/gu, "");
  const title = job.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  return `${company}|${title}`;
}
