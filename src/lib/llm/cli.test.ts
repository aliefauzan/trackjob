import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AssistantError, blocksEveryCall, isLoginError, runCli } from "./cli";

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
  });

  it("stops a CLI that takes too long", async () => {
    await expect(run({ bin: script("sleep", "exec sleep 5"), timeoutMs: 200 })).rejects.toThrow(/^Codex CLI timed out/);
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

  it("knows which errors every next call would hit too", () => {
    expect(blocksEveryCall("Claude error: Not logged in")).toBe(true);
    expect(blocksEveryCall('Codex CLI not found ("codex"). …')).toBe(true);
    expect(blocksEveryCall("Antigravity error: not enabled for background work until …")).toBe(true);
    expect(blocksEveryCall("Claude CLI timed out after 120s")).toBe(false);
  });
});
