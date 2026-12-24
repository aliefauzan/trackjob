import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import { AssistantError, blocksEveryCall, isLoginError, parseJsonObject, runCli, withWorkDir } from "./cli";

// These start real programs, which is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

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

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const pidIn = (file: string) => Number(fs.readFileSync(file, "utf8").trim());
const until = async (ok: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
  return ok();
};

describe("what runCli leaves behind", () => {
  it("stops the programs the CLI started too, also when they ignore a polite stop", async () => {
    const pid = path.join(dir, "stubborn.pid");
    // Like the npm wrappers: a script that starts the real program and waits for it.
    const inner = script("inner", `trap '' TERM; echo $$ > '${pid}'; while :; do sleep 0.1; done`);
    // On a busy computer a program needs seconds to start; it must run before it can be stopped.
    const p = run({ bin: script("wrapper", `'${inner}' & wait`), timeoutMs: 6000, killAfterMs: 300 });
    await expect(p).rejects.toMatchObject({ kind: "timeout" });
    expect(await until(() => !alive(pidIn(pid)))).toBe(true);
  }, 25_000);

  it("answers when the CLI ends, even if something it started keeps the output open", async () => {
    const t = Date.now();
    const res = await run({ bin: script("leaky", "sleep 6 & echo done"), timeoutMs: 5500 });
    expect(res).toMatchObject({ code: 0, stdout: "done\n" });
    expect(Date.now() - t).toBeLessThan(4500);
  });

  it("stops a CLI that never stops talking", async () => {
    const p = run({ bin: script("yes", "exec yes aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"), maxOutput: 3_000_000 });
    await expect(p).rejects.toThrow(/^Codex CLI sent more than 3 MB/);
  });

  it("stops the CLI and removes the work folder when this process is stopped", async () => {
    const pid = path.join(dir, "orphan.pid");
    const cwd = path.join(dir, "orphan.cwd");
    const cli = script("orphan", `echo $$ > '${pid}'; pwd > '${cwd}'; exec sleep 30`);
    const file = path.join(dir, "parent.ts");
    fs.writeFileSync(file, `import { runCli, withWorkDir } from ${JSON.stringify(path.resolve("src/lib/llm/cli.ts"))};
      void withWorkDir((cwd) => runCli({ label: "X", bin: ${JSON.stringify(cli)}, args: [], cwd, timeoutMs: 60000, installHint: "" }));`);
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
      fs.rmSync(cwd, { force: true });
      const parent = spawn(process.execPath, ["--import", "tsx", file], { stdio: "ignore" });
      expect(await until(() => fs.existsSync(cwd) && fs.readFileSync(cwd, "utf8").trim() !== "", 15_000)).toBe(true);
      const ended = new Promise((r) => parent.on("exit", (_code, sig) => r(sig)));
      parent.kill(signal);
      expect(await ended).toBe(signal);
      expect(await until(() => !alive(pidIn(pid)))).toBe(true);
      expect(fs.existsSync(fs.readFileSync(cwd, "utf8").trim())).toBe(false);
    }
  }, 40_000);
});

describe("starting a CLI", () => {
  it("explains a path that is a folder or not a program, and stops the queue", async () => {
    const plain = path.join(dir, "plain");
    fs.writeFileSync(plain, "x", { mode: 0o644 });
    for (const bin of [dir, plain, `${plain}/claude`]) {
      const p = run({ bin });
      await expect(p).rejects.toMatchObject({ kind: "missing" });
      await expect(p).rejects.toThrow(/^Codex CLI/);
    }
  });

  it("knows ~ and paths with spaces", async () => {
    const home = path.join(dir, "home dir");
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, "my cli"), "#!/bin/sh\necho hi\n", { mode: 0o755 });
    const before = process.env.HOME;
    process.env.HOME = home;
    try {
      expect((await run({ bin: "~/my cli" })).stdout).toBe("hi\n");
    } finally {
      process.env.HOME = before;
    }
  });
});

describe("parseJsonObject", () => {
  it("finds the object between notices, in a code fence, and with fences inside its texts", () => {
    expect(parseJsonObject('{"a":1}')).toEqual({ a: 1 });
    expect(parseJsonObject('Update available {2.0}\n{"a":1}\n')).toEqual({ a: 1 });
    expect(parseJsonObject('Here you go:\n```json\n{"a":1}\n```\nBye')).toEqual({ a: 1 });
    expect(parseJsonObject('Sure! {"a":"```js\\nx\\n```"} done')).toEqual({ a: "```js\nx\n```" });
  });
  it("gives null for anything else", () => {
    for (const t of ["", "null", "[]", "7", '{"a":', "no json"]) expect(parseJsonObject(t)).toBeNull();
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
