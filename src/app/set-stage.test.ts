import { expect, it, vi } from "vitest";

const hooks = vi.hoisted(() => ({ changeStage: vi.fn(), markSent: vi.fn(), skipVacancy: vi.fn() }));
vi.mock("@/lib/stage-hooks", () => hooks);
const repo = vi.hoisted(() => ({ stage: "ready", updateJob: vi.fn() }));
vi.mock("@/lib/repo", () => ({ getJob: async () => ({ id: 7, stage: repo.stage, starred: 1 }), updateJob: repo.updateJob }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { setJobStage, setStar } from "./actions";

it("Nunggu balasan from Ganti tahap also plans the follow-up", async () => {
  await setJobStage(7, "applied");
  expect(hooks.markSent).toHaveBeenCalledWith(7, undefined);
  await setJobStage(7, "rejected");
  expect(hooks.changeStage).toHaveBeenCalledWith(7, "rejected", undefined);
  expect(hooks.markSent).toHaveBeenCalledTimes(1);
});

it("a button from before the job moved on changes nothing and says so", async () => {
  hooks.changeStage.mockClear();
  repo.stage = "applied";
  expect(await setJobStage(7, "skipped", "Skipped manually", "shortlisted")).toMatchObject({ ok: false, error: expect.stringContaining("Nunggu balasan") });
  expect(hooks.changeStage).not.toHaveBeenCalled();
  // The AI shortlisted it while the list was open: still undecided, so the button still counts.
  repo.stage = "shortlisted";
  await setJobStage(7, "skipped", "Skipped manually", "new");
  expect(hooks.skipVacancy).toHaveBeenCalledWith(7, "Skipped manually");
});

it("the choice that is already there is not refused", async () => {
  repo.stage = "skipped";
  expect(await setJobStage(7, "skipped", "Skipped manually", "shortlisted")).toBeUndefined();
});

it("Simpan never takes off a star that another tab already gave", async () => {
  await setStar(7, true);
  expect(repo.updateJob).toHaveBeenCalledWith(7, { starred: 1 });
});
