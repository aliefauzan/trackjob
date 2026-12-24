import { afterEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ query: vi.fn(async () => []) }));
vi.mock("../auth", () => ({ currentOwnerId: async () => "owner-1" }));
vi.mock("../db", () => ({ getDb: () => Object.assign(m.query, { json: (v: unknown) => v }) }));

import { finishRun } from "./store";

afterEach(() => vi.useRealTimers());

it("closes the run when the database is back, so the next hunt is not refused", async () => {
  vi.useFakeTimers();
  const away = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
  m.query.mockRejectedValueOnce(away).mockRejectedValueOnce(away);
  const done = finishRun(1, "failed");
  await vi.advanceTimersByTimeAsync(3000);
  await done;
  expect(m.query).toHaveBeenCalledTimes(3);
});

it("does not repeat a query that is wrong", async () => {
  m.query.mockReset();
  m.query.mockRejectedValueOnce(Object.assign(new Error("syntax error"), { code: "42601" }));
  await expect(finishRun(1, "failed")).rejects.toThrow("syntax error");
  expect(m.query).toHaveBeenCalledTimes(1);
});
