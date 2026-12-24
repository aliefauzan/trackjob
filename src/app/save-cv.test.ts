import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ setProfile: vi.fn(async () => {}) }));
vi.mock("@/lib/settings", () => ({ getProfile: async () => ({ cv: {}, rawText: "teks", updatedAt: "2026-12-25 02:00:00" }), setProfile: m.setProfile, getConfig: vi.fn(), setConfig: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { saveMasterCv } from "./actions";

it("an editor from before the CV was replaced does not put the old CV back", async () => {
  const cv = JSON.stringify({ name: "Rani Contoh" });
  expect(await saveMasterCv(cv, "2026-12-24 02:00:00")).toMatchObject({ ok: false, error: expect.stringContaining("sudah diganti") });
  expect(m.setProfile).not.toHaveBeenCalled();
  expect(await saveMasterCv(cv, "2026-12-25 02:00:00")).toEqual({ ok: true, version: "2026-12-25 02:00:00" });
  expect(m.setProfile).toHaveBeenCalledWith(expect.objectContaining({ rawText: "teks" }));
});
