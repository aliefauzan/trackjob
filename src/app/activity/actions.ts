"use server";

import { runTask } from "@/app/actions";
import * as repo from "@/lib/repo";
import { canRetry, taskPayload } from "./describe";

/** Runs a failed task again. The page can be old: when the same work started since, there is nothing left to do. */
export async function retryTask(id: number) {
  const tasks = await repo.listTasks(100);
  const i = tasks.findIndex((t) => t.id === id);
  if (i < 0 || !canRetry(tasks[i], tasks.slice(0, i))) return { ok: true as const };
  const payload = taskPayload(tasks[i]);
  if (tasks[i].type === "score" && Array.isArray(payload.jobIds)) {
    // A rating that stopped half way: the jobs it did rate keep their rating, and cost nothing a second time.
    const jobs = await Promise.all(payload.jobIds.map((jobId) => repo.getJob(Number(jobId))));
    const left = jobs.filter((j) => j && !(j.scored_at && j.scored_at >= tasks[i].created_at)).map((j) => j!.id);
    if (!left.length) return { ok: true as const };
    // The shorter list is no longer the same payload: `retryOf` says whose work it goes on with.
    if (left.length < payload.jobIds.length) Object.assign(payload, { jobIds: left, retryOf: id });
  }
  return runTask(tasks[i].type, payload);
}
