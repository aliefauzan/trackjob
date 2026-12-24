import { expect, it, vi } from "vitest";
import { applicantConfigSchema } from "@/lib/config";

const m = vi.hoisted(() => ({ stored: {} as object, follow: vi.fn(async () => {}) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/db", () => ({ getDb: vi.fn(), UPLOAD_DIR: "/tmp", CV_DIR: "/tmp", DATA_DIR: "/tmp", BROWSER_PROFILE_DIR: "/tmp" }));
vi.mock("@/lib/answer-seeds", () => ({ followApplicant: m.follow, saveAnswerSeeds: vi.fn() }));
vi.mock("@/lib/settings", () => ({ getConfig: async () => m.stored, setConfig: async (_: string, v: object) => (m.stored = v), getProfile: vi.fn(), setProfile: vi.fn() }));

const { saveApplicant } = await import("./actions");

it("Data diri left open in a tab keeps the salary that the CLI saved meanwhile", async () => {
  const base = applicantConfigSchema.parse({ city: "Denpasar", expectedSalary: "12000000" });
  m.stored = { ...base, expectedSalary: "15000000" };
  const res = await saveApplicant(base, { ...base, noticePeriod: "2 minggu" });
  expect(res).toMatchObject({ ok: true, value: { expectedSalary: "15000000", noticePeriod: "2 minggu", city: "Denpasar" } });
  expect(m.follow).toHaveBeenCalledWith(expect.objectContaining({ expectedSalary: "15000000" }), expect.objectContaining({ expectedSalary: "15000000" }));
});
