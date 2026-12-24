import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ enqueueTask: vi.fn(async () => 5) }));
vi.mock("@/lib/repo", () => ({ enqueueTask: m.enqueueTask, getJob: async () => ({ id: 7 }) }));
vi.mock("@/lib/settings", () => ({ getProfile: async () => ({ cv: {} }), getConfig: vi.fn(), setConfig: vi.fn(), setProfile: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { runTask } from "./actions";

beforeEach(() => m.enqueueTask.mockClear());

it("queues the work that a page may ask for", async () => {
  expect(await runTask("score", { jobIds: [7] })).toMatchObject({ ok: true });
});

it("never queues reading a file, an unknown type or a type in disguise", async () => {
  for (const [type, payload] of [["parse_cv", { pdfPath: "/etc/hosts" }], ["parse_cv", {}], [["parse_cv"], { pdfPath: "/etc/hosts" }], [{ toString: () => "parse_cv" }, {}], ["nope", {}], [null, {}], ["score", null], ["score", []]] as [never, never][])
    expect(await runTask(type, payload), JSON.stringify(type)).toMatchObject({ ok: false });
  expect(m.enqueueTask).not.toHaveBeenCalled();
});
