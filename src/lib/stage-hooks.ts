import { closeApplyRun, runStatusForStage } from "./apply-runs";
import { enqueueTask, setStage } from "./repo";
import { getConfig } from "./settings";
import { INTERVIEW_STAGES, type Stage } from "./types";

/** Move a job to a new stage, close its open apply run, and fire follow-on automation (e.g. interview prep). */
export async function changeStage(jobId: number, stage: Stage, message?: string) {
  const [before, automation] = await Promise.all([setStage(jobId, stage, message), getConfig("automation")]);
  const runStatus = runStatusForStage(stage);
  if (runStatus) await closeApplyRun(jobId, runStatus);
  // Deleted in another tab: nothing to prepare for.
  if (!before) return before;
  if (automation.autoPrepOnInterview && INTERVIEW_STAGES.includes(stage) && stage !== "assessment") {
    await enqueueTask("prep", { jobId, stage });
  }
  return before;
}
