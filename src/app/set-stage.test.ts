import { expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({ changeStage: vi.fn(), markSent: vi.fn() }));
vi.mock("@/lib/stage-hooks", () => hooks);
vi.mock("@/lib/repo", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { setJobStage } from "./actions";

it("Nunggu balasan from Ganti tahap also plans the follow-up", async () => {
  await setJobStage(7, "applied");
  expect(hooks.markSent).toHaveBeenCalledWith(7, undefined);
  await setJobStage(7, "rejected");
  expect(hooks.changeStage).toHaveBeenCalledWith(7, "rejected", undefined);
  expect(hooks.markSent).toHaveBeenCalledTimes(1);
});
