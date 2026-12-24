import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ enqueueTask: vi.fn(async () => 5), owns: vi.fn(async () => true) }));
vi.mock("@/lib/repo", () => ({ enqueueTask: m.enqueueTask, getJob: async () => ({ id: 7 }) }));
vi.mock("@/lib/settings", () => ({ getProfile: async () => ({ cv: {} }), getConfig: vi.fn(), setConfig: vi.fn(), setProfile: vi.fn() }));
vi.mock("@/lib/auth", () => ({ currentOwnerId: async () => "me" }));
vi.mock("@/lib/this-computer", () => ({ NOT_YOURS: "not yours", ownsThisComputer: m.owns, requireThisComputer: async () => { if (!(await m.owns())) throw new Error("not yours"); } }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { runTask, startScraperSignIn, syncCvFromDocs } from "./actions";

beforeEach(() => m.enqueueTask.mockClear());

it("queues the work that a page may ask for", async () => {
  expect(await runTask("score", { jobIds: [7] })).toMatchObject({ ok: true });
});

it("never queues reading a file, an unknown type or a type in disguise", async () => {
  for (const [type, payload] of [["parse_cv", { pdfPath: "/etc/hosts" }], ["parse_cv", {}], [["parse_cv"], { pdfPath: "/etc/hosts" }], [{ toString: () => "parse_cv" }, {}], ["nope", {}], [null, {}], ["score", null], ["score", []]] as [never, never][])
    expect(await runTask(type, payload), JSON.stringify(type)).toMatchObject({ ok: false });
  expect(m.enqueueTask).not.toHaveBeenCalled();
});

it("does nothing on this computer for an account that does not own it", async () => {
  m.owns.mockResolvedValue(false);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://127.0.0.1:1");
  expect(await runTask("signin", { site: "linkedin" })).toEqual({ ok: false, error: "not yours" });
  expect(await startScraperSignIn("linkedin")).toMatchObject({ ok: false });
  expect(await syncCvFromDocs()).toEqual({ ok: false, error: "not yours" });
  expect(m.enqueueTask).not.toHaveBeenCalled();

  m.owns.mockResolvedValue(true);
  expect(await runTask("signin", { site: "linkedin" })).toMatchObject({ ok: true });
});
