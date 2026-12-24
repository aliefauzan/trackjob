import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AssistantError, blocksEveryCall, isLoginError, runCli, withWorkDir } from "./cli";

let dir: string;
const script = (name: string, body: string) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return file;
};
const run = (o: Partial<Parameters<typeof runCli>[0]> & { bin: string }) =>
  runCli({ label: "Codex", args: [], cwd: dir, timeoutMs: 10_000, installHint: "install it", ...o });

beforeAll(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), "trackjob-cli-"))));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("runCli", () => {
  it("names the chosen assistant and how to install it when the CLI is missing", async () => {
    const p = run({ label: "Antigravity", bin: "/tidak/ada/agy", installHint: "pasang agy" });
    await expect(p).rejects.toThrow('Antigravity CLI not found ("/tidak/ada/agy"). pasang agy');
    await expect(p).rejects.toBeInstanceOf(AssistantError);
    await expect(p).rejects.toMatchObject({ kind: "missing" });
  });

  it("stops a CLI that takes too long", async () => {
    const p = run({ bin: script("sleep", "exec sleep 5"), timeoutMs: 200 });
    await expect(p).rejects.toThrow(/^Codex CLI timed out/);
    await expect(p).rejects.toMatchObject({ kind: "timeout" });
  });

  it("returns the exit code and both streams, and sends stdin whole", async () => {
    const stdin = "é".repeat(200_000);
    const res = await run({ bin: script("cat", "cat; echo oops >&2; exit 3"), stdin });
    expect(res.code).toBe(3);
    expect(res.stdout).toBe(stdin);
    expect(res.stderr).toBe("oops\n");
  });

  it("survives a CLI that exits before it reads a long prompt", async () => {
    const res = await run({ bin: script("early", "echo 'Not logged in' >&2; exit 1"), stdin: "x".repeat(2_000_000) });
    expect(res).toMatchObject({ code: 1, stderr: "Not logged in\n" });
  });
});

describe("error kinds", () => {
  it("recognises an expired login in the words each CLI uses", () => {
    for (const m of [
      "Your refresh token was revoked. Please sign in again.",
      "Failed to authenticate. API Error: 401",
      "Not logged in",
      "unexpected status 401 Unauthorized",
    ]) expect(isLoginError(m)).toBe(true);
    expect(isLoginError("Codex CLI timed out after 120s")).toBe(false);
  });

  it("stops a queue only for a kind every next call would hit, whatever the text says", () => {
    for (const kind of ["login", "missing", "disabled"] as const) expect(blocksEveryCall(new AssistantError("x", kind))).toBe(true);
    for (const kind of ["timeout", "other"] as const) expect(blocksEveryCall(new AssistantError("401 not logged in", kind))).toBe(false);
    expect(blocksEveryCall(new AssistantError("401 not logged in"))).toBe(false);
    expect(blocksEveryCall(new Error("Claude error: Not logged in"))).toBe(false);
  });
});

describe("withWorkDir", () => {
  it("gives a new, empty, private folder and removes it, also after a failure", async () => {
    const seen: string[] = [];
    const use = (fail: boolean) =>
      withWorkDir(async (cwd) => {
        seen.push(cwd);
        expect(fs.readdirSync(cwd)).toEqual([]);
        expect(fs.statSync(cwd).mode & 0o077).toBe(0);
        fs.writeFileSync(path.join(cwd, "x"), "");
        if (fail) throw new Error("boom");
      });
    await use(false);
    await expect(use(true)).rejects.toThrow("boom");
    expect(new Set(seen).size).toBe(2);
    expect(seen.some((d) => fs.existsSync(d))).toBe(false);
  });
});
