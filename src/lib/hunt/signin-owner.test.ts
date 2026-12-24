import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ spawn: vi.fn(() => { throw new Error("started"); }), execFile: vi.fn((..._: unknown[]) => { throw new Error("started"); }) }));
vi.mock("node:child_process", async (real) => ({ ...(await real<typeof import("node:child_process")>()), spawn: m.spawn, execFile: m.execFile }));
vi.mock("../db", async (real) => ({ ...(await real<typeof import("../db")>()), getDb: () => async (text: TemplateStringsArray) => (text.join("").includes("auth.users") ? [{ id: "owner" }] : []) }));
vi.mock("./store", async (real) => ({ ...(await real<typeof import("./store")>()), listRuns: async () => [] }));

import { runAsOwner } from "../auth";
import { focusChromeTab } from "../chrome-tab";
import { ownMasterData } from "../cv/master-docs";
import { signinTask } from "./tasks";

// A row can get into `tasks` in more ways than the buttons: the work itself has to refuse.
it("starts nothing on this computer for the task of another account", async () => {
  await runAsOwner("guest", async () => {
    await expect(signinTask({ site: "linkedin" }, () => {})).rejects.toThrow("pemilik komputer");
    await expect(ownMasterData()).rejects.toThrow("pemilik komputer");
    expect(await focusChromeTab("https://example.com/jobs/1", undefined, "darwin")).toMatchObject({ ok: false });
  });
  expect(m.spawn).not.toHaveBeenCalled();
  expect(m.execFile).not.toHaveBeenCalled();
});

it("opens the window for the owner", async () => {
  await expect(runAsOwner("owner", () => signinTask({ site: "linkedin" }, () => {}))).rejects.toThrow("started");
  expect(m.spawn).toHaveBeenCalledTimes(1);
});
