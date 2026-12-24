import { closeApplyRun, FOLLOW_UP_NOTE, reopenSentRun, runStatusForStage, stagePatch } from "./apply-runs";
import { cancelQueuedForJob, enqueueTask, getJob, setStage, updateJob, waitingVacancies } from "./repo";
import { copiesOf } from "./same-vacancy";
import { getConfig } from "./settings";
import { INTERVIEW_STAGES, type Stage } from "./types";
import { addWorkingDays } from "./working-days";

/** Move a job to a new stage, close its open apply run, and fire follow-on automation (e.g. interview prep). */
export async function changeStage(jobId: number, stage: Stage, message?: string) {
  const [before, automation] = await Promise.all([getJob(jobId), getConfig("automation")]);
  if (!before) return undefined;
  const patch = stagePatch(before, stage);
  const unsent = "applied_at" in patch;
  // The date goes off the job, so the timeline keeps it.
  const undone = before.applied_at ? `Batal terkirim. Tadinya dicatat ${new Date(before.applied_at).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}` : undefined;
  const after = await setStage(jobId, stage, message ?? (unsent ? undone : undefined));
  if (Object.keys(patch).length) await updateJob(jobId, patch);
  const runStatus = runStatusForStage(stage);
  if (runStatus) await closeApplyRun(jobId, runStatus);
  if (["rejected", "withdrawn", "skipped"].includes(stage)) await cancelQueuedForJob(jobId);
  if (unsent && stage === "ready") await reopenSentRun(jobId);
  if (before.stage !== stage && automation.autoPrepOnInterview && INTERVIEW_STAGES.includes(stage) && stage !== "assessment") {
    await enqueueTask("prep", { jobId, stage });
  }
  return after;
}

/**
 * "Lewati", "Nggak jadi" and `tj stage <id> skipped`. The lists show one vacancy from two sites as one row,
 * so skipping it must not bring up its copy as a new match. Returns the copies that went along.
 */
export async function skipVacancy(jobId: number, message?: string): Promise<number[]> {
  const job = await getJob(jobId);
  if (!job) return [];
  const [waiting, { shortlistMinScore }] = await Promise.all([waitingVacancies(), getConfig("automation")]);
  const copies = copiesOf({ ...job, text_length: job.description_text?.length ?? 0 }, !["new", "shortlisted"].includes(job.stage), waiting, shortlistMinScore);
  await changeStage(jobId, "skipped", message);
  for (const id of copies) await changeStage(id, "skipped", "Dilewati bareng loker yang sama dari situs lain");
  return copies;
}

/**
 * Sent without the "Sudah terkirim?" dialog ("Ganti tahap", `tj add`): the follow-up gets the usual number of days.
 * A date from before it was sent was about sending it ("closes on Friday"), so it does not count as one.
 */
export async function markSent(jobId: number, message?: string) {
  const before = await getJob(jobId);
  await changeStage(jobId, "applied", message);
  if (!before || (before.next_action_at && !["new", "shortlisted", "ready", "skipped"].includes(before.stage))) return;
  const { followUpAfterDays } = await getConfig("automation");
  await updateJob(jobId, { next_action_at: addWorkingDays(new Date(), followUpAfterDays).toISOString(), next_action_note: { ...before, ...stagePatch(before, "applied") }.next_action_note || FOLLOW_UP_NOTE });
}
