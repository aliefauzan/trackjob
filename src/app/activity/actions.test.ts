import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ tasks: [] as object[], jobs: {} as Record<number, object>, runTask: vi.fn(async () => ({ ok: true, taskId: 9 })) }));
vi.mock("@/app/actions", () => ({ runTask: m.runTask }));
vi.mock("@/lib/repo", () => ({ listTasks: async () => m.tasks, getJob: async (id: number) => m.jobs[id] }));

import { retryTask } from "./actions";

const failed = { id: 1, type: "score", status: "failed", payload: '{"jobIds":[4]}', result: null, created_at: "2026-01-02T10:00:00.000Z" };
beforeEach(() => void Object.assign(m, { tasks: [failed], jobs: { 4: { id: 4, scored_at: null } } }));

it("runs the failed work again with the same payload", async () => {
  await retryTask(1);
  expect(m.runTask).toHaveBeenCalledWith("score", { jobIds: [4] });
});

it("does nothing from an old page, when that work ran again meanwhile", async () => {
  m.tasks = [{ ...failed, id: 2, status: "done" }, failed];
  expect(await retryTask(1)).toEqual({ ok: true });
  expect(m.runTask).not.toHaveBeenCalled();
});

it("refuses what must not be repeated, whatever id the browser sends", async () => {
  m.tasks = [{ ...failed, type: "apply" }];
  await retryTask(1);
  await retryTask(777);
  expect(m.runTask).not.toHaveBeenCalled();
});

it("goes on with the jobs that a stopped rating left, and pays for no job twice", async () => {
  m.tasks = [{ ...failed, payload: '{"jobIds":[4,5,6]}' }];
  Object.assign(m.jobs, { 5: { id: 5, scored_at: "2026-01-02T10:01:00.000Z" }, 6: { id: 6, scored_at: "2025-12-01T00:00:00.000Z" } });
  await retryTask(1);
  expect(m.runTask).toHaveBeenCalledWith("score", { jobIds: [4, 6], retryOf: 1 });
  // The button of the first one goes away: its work goes on in the second.
  m.runTask.mockClear();
  m.tasks = [{ ...failed, id: 2, status: "queued", payload: '{"jobIds":[4,6],"retryOf":1}' }, ...m.tasks];
  await retryTask(1);
  expect(m.runTask).not.toHaveBeenCalled();
});
