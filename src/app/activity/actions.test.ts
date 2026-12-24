import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ tasks: [] as object[], runTask: vi.fn(async () => ({ ok: true, taskId: 9 })) }));
vi.mock("@/app/actions", () => ({ runTask: m.runTask }));
vi.mock("@/lib/repo", () => ({ listTasks: async () => m.tasks }));

import { retryTask } from "./actions";

const failed = { id: 1, type: "score", status: "failed", payload: '{"jobIds":[4]}', result: null };
beforeEach(() => void (m.tasks = [failed]));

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
