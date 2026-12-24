import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ tasks: [] as object[] }));
vi.mock("@/lib/repo", () => ({ listTasks: async () => m.tasks }));

import { GET } from "./route";

it("names the failures whose work was started again, so their red card goes away", async () => {
  const task = (id: number, type: string, status: string, payload = "{}") => ({ id, type, status, payload, error: null });
  m.tasks = [
    task(9, "score", "done", '{"jobIds":[2]}'),
    task(8, "tailor", "queued", '{"jobId":1}'),
    task(5, "score", "failed", '{"jobIds":[1,2]}'),
    task(4, "tailor", "failed", '{"jobId":7}'),
    task(3, "tailor", "failed", '{"jobId":1}'),
  ];
  expect((await (await GET()).json()).redone).toEqual([5, 3]);
});
