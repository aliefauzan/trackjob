import { closeApplyRun, FOLLOW_UP_NOTE, isFollowUpNote, reopenSentRun, runStatusForStage, stagePatch } from "./apply-runs";
import { cancelQueuedForJob, enqueueTask, getJob, setStage, updateJob, waitingVacancies } from "./repo";
import { copiesOf } from "./same-vacancy";
import { getConfig, getProfile } from "./settings";
import { INTERVIEW_STAGES, type Stage } from "./types";
import { addWorkingDays } from "./working-days";

/** Move a job to a new stage, close its open apply run, and fire follow-on automation (e.g. interview prep). */
export async function changeStage(jobId: number, stage: Stage, message?: string) {
  const [before, automation] = await Promise.all([getJob(jobId), getConfig("automation")]);
  if (!before) return undefined;
  const patch = stagePatch(before, stage);
  const unsent = "applied_at" in patch;
  const date = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { dateStyle: "medium" });
  // A task and its last day also go when a test turns into an interview or an offer.
  const step = [
    before.todo && patch.todo === null && `langkah: ${before.todo}`,
    before.next_action_at && patch.next_action_at === null && !isFollowUpNote(before.next_action_note) && `tanggal ${date(before.next_action_at)}`,
  ];
  // These go off the job, so the timeline keeps them: a card dropped in the wrong column can be put right.
  const lost = [
    before.applied_at && unsent && `terkirim ${date(before.applied_at)}`,
    before.interview_at && unsent && `interview ${new Date(before.interview_at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}`,
    ...step,
  ].filter(Boolean).join(", ");
  const undone = lost ? `${unsent ? "Batal terkirim. " : ""}Tadinya dicatat ${lost}` : null;
  const after = await setStage(jobId, stage, [message, undone].filter(Boolean).join(". ") || undefined);
  if (Object.keys(patch).length) await updateJob(jobId, patch);
  const runStatus = runStatusForStage(stage);
  if (runStatus) await closeApplyRun(jobId, runStatus);
  if (["accepted", "rejected", "withdrawn", "skipped"].includes(stage)) await cancelQueuedForJob(jobId);
  if (unsent && stage === "ready") await reopenSentRun(jobId);
  // Without a CV the prep can only fail, and a red card for something nobody asked for confuses.
  if (before.stage !== stage && automation.autoPrepOnInterview && INTERVIEW_STAGES.includes(stage) && stage !== "assessment" && (await getProfile()).cv) {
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
  // A sent application that was skipped by mistake still has its follow-up.
  const wasSent = before && (before.stage === "skipped" ? !!before.applied_at : !["new", "shortlisted", "ready"].includes(before.stage));
  const moved = before && { ...before, ...stagePatch(before, "applied") };
  if (!moved || (moved.next_action_at && wasSent)) return;
  const { followUpAfterDays } = await getConfig("automation");
  await updateJob(jobId, { next_action_at: addWorkingDays(new Date(), followUpAfterDays).toISOString(), next_action_note: moved.next_action_note || FOLLOW_UP_NOTE });
}
