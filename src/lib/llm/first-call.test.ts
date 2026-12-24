import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const dir = vi.hoisted(() => `${process.env.TMPDIR || "/tmp"}/trackjob-first-call-${process.pid}`);
vi.mock("../db", () => ({ DATA_DIR: dir }));

import { AssistantError } from "./cli";
import { firstCallAlone } from "./first-call";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lock = path.join(dir, "assistant-codex.lock");
const ok = path.join(dir, "assistant-codex.ok");

beforeEach(() => fs.rmSync(dir, { recursive: true, force: true }));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Runs calls at the same moment; `log` shows the order in which they started and ended. */
function calls(ms = 40, fail?: (n: number) => Error | null) {
  const log: string[] = [];
  const one = (n: number, aloneMs?: number) =>
    firstCallAlone("codex", async () => {
      log.push(`+${n}`);
      await sleep(ms);
      log.push(`-${n}`);
      const e = fail?.(n);
      if (e) throw e;
      return n;
    }, aloneMs);
  return { log, one };
}

describe("firstCallAlone", () => {
  it("lets one call finish before the others start, then runs them together", async () => {
    const { log, one } = calls();
    expect(await Promise.all([one(1), one(2), one(3)])).toEqual([1, 2, 3]);
    expect(log.slice(0, 2)).toEqual(["+1", "-1"]);
    expect(fs.existsSync(lock)).toBe(false);
    log.length = 0;
    await Promise.all([one(4), one(5)]);
    expect(log.slice(0, 2)).toEqual(["+4", "+5"]);
  });

  it("goes one by one while no call succeeds, and starts over after a dead login", async () => {
    const { log, one } = calls(20, () => new AssistantError("Codex error: revoked", "login"));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(ok, "");
    await expect(one(1)).rejects.toThrow("revoked");
    expect(fs.existsSync(ok)).toBe(false);
    log.length = 0;
    await Promise.allSettled([one(2), one(3)]);
    expect(log[1]).toBe(log[0].replace("+", "-"));
  });

  it("keeps the others waiting only as long as a login renewal can take", async () => {
    const { log, one } = calls(1500);
    await Promise.all([one(1, 100), one(2)]);
    expect(log).toEqual(["+1", "+2", "-1", "-2"]);
  });

  it("goes alone again after a pause", async () => {
    const { log, one } = calls();
    await one(0);
    const old = new Date(Date.now() - 31 * 60_000);
    fs.utimesSync(ok, old, old);
    log.length = 0;
    await Promise.all([one(1), one(2)]);
    expect(log.slice(0, 2)).toEqual(["+1", "-1"]);
  });

  it("does not wait for a process that is gone", async () => {
    const dead = spawn("true");
    await new Promise((r) => dead.on("exit", r));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(lock, String(dead.pid));
    expect(await calls().one(1)).toBe(1);
    // And not for a number that another program has now.
    fs.rmSync(ok);
    fs.writeFileSync(lock, String(process.pid));
    const old = new Date(Date.now() - 100_000);
    fs.utimesSync(lock, old, old);
    expect(await calls().one(1)).toBe(1);
  });

  it("works when the data folder cannot be written", async () => {
    fs.writeFileSync(dir, "a file, not a folder");
    expect(await calls().one(1)).toBe(1);
  });
});
