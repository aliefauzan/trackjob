import { closeApplyRun, reopenSentRun, runStatusForStage, stagePatch } from "./apply-runs";
import { enqueueTask, getJob, setStage, updateJob } from "./repo";
import { getConfig } from "./settings";
import { INTERVIEW_STAGES, type Stage } from "./types";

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
  if (before.stage === "applied" && stage === "ready") await reopenSentRun(jobId);
  if (before.stage !== stage && automation.autoPrepOnInterview && INTERVIEW_STAGES.includes(stage) && stage !== "assessment") {
    await enqueueTask("prep", { jobId, stage });
  }
  return after;
}
