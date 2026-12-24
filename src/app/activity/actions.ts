"use server";

import { runTask } from "@/app/actions";
import * as repo from "@/lib/repo";
import { canRetry, taskPayload } from "./describe";

/** Runs a failed task again. The page can be old: when the same work started since, there is nothing left to do. */
export async function retryTask(id: number) {
  const tasks = await repo.listTasks(100);
  const i = tasks.findIndex((t) => t.id === id);
  if (i < 0 || !canRetry(tasks[i], tasks.slice(0, i))) return { ok: true as const };
  return runTask(tasks[i].type, taskPayload(tasks[i]));
}
