"use server";

import { revalidatePath } from "next/cache";
import { closeApplyRun, isOpen, latestApplyRuns, resumeApplyRun, salaryAnswer, setMailDone } from "@/lib/apply-runs";
import { requireUser } from "@/lib/auth";
import { focusChromeTab, type FocusResult } from "@/lib/chrome-tab";
import * as repo from "@/lib/repo";
import { ownsThisComputer } from "@/lib/this-computer";
import { getConfig } from "@/lib/settings";
import type { ApplyRun } from "@/lib/types";

const refresh = () => revalidatePath("/", "layout");

/** What the "Lamar" dialog needs, read when it opens. */
export async function applyOptions(jobId: number): Promise<{ assistant: ApplyRun["assistant"]; cvHome: "docs" | "pdf"; running: ApplyRun["assistant"] | null }> {
  const [{ assistant }, { cvHome }, runs] = await Promise.all([getConfig("llm"), getConfig("tailoring"), latestApplyRuns([jobId])]);
  const run = runs.get(jobId);
  return { assistant, cvHome, running: run && isOpen(run.status) ? run.assistant : null };
}

export interface SentDefaults {
  cvUrl: string;
  cvLabel: string;
  /** TrackJob made a PDF for this job. */
  pdf: boolean;
  salary: string;
  followUpDays: number;
  /** Without anyone to write to, the follow-up never shows on Hari ini. */
  hasContact: boolean;
}

/** What the "Sudah terkirim?" dialog starts with: the linked CV and the salary the assistant entered. */
export async function sentDefaults(jobId: number): Promise<SentDefaults | null> {
  const [job, runs, pdfs, automation] = await Promise.all([repo.getJob(jobId), latestApplyRuns([jobId]), repo.latestPdfs([jobId]), getConfig("automation")]);
  if (!job) return null;
  return {
    cvUrl: job.cv_doc_url ?? "",
    cvLabel: job.cv_doc_label ?? "",
    pdf: pdfs.some((p) => p.kind === "cv"),
    salary: salaryAnswer(runs.get(jobId)?.answers ?? []),
    followUpDays: automation.followUpAfterDays,
    hasContact: !!(job.contact_name || job.contact_email),
  };
}

/** Only looks at the user's own Chrome on this Mac. Never opens or changes a page. */
export async function openForm(url: string): Promise<FocusResult> {
  const { id } = await requireUser();
  if (!(await ownsThisComputer(id))) return { ok: false, reason: "unsupported", message: "TrackJob ini jalan di komputer orang lain. Cari tab form-nya di browser lo." };
  return focusChromeTab(String(url).slice(0, 4000));
}

/** "Berhenti": the job stays in Siap dikirim, the assistant's next report is refused. */
export async function stopRun(jobId: number) {
  await closeApplyRun(jobId, "stopped");
  refresh();
}

/** "Sudah beres": the user did their part, the assistant can go on. */
export async function resumeRun(jobId: number) {
  await resumeApplyRun(jobId);
  refresh();
}

export async function markMailDone(id: number, done: boolean) {
  await setMailDone(id, done);
  refresh();
}
