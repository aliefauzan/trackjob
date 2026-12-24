import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const dir = vi.hoisted(() => `${process.env.TMPDIR || "/tmp"}/trackjob-claude-${process.pid}`);
vi.mock("../db", () => ({ DATA_DIR: dir }));

import { ClaudeError, runClaude } from "./claude";
import { AssistantError } from "./cli";

// These start real programs, which is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

/** A fake `claude` that records its arguments and answers with `envelope`. */
function fakeClaude(envelope: unknown, exit = 0) {
  const file = path.join(dir, `claude-${Math.random().toString(36).slice(2)}`);
  fs.writeFileSync(
    file,
    `#!${process.execPath}\nconst fs=require("fs");let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{fs.writeFileSync(${JSON.stringify(`${file}.json`)},JSON.stringify({args:process.argv.slice(2),stdin:s}));process.stdout.write(${JSON.stringify(JSON.stringify(envelope))});process.exitCode=${exit}})`,
    { mode: 0o755 },
  );
  return { bin: file, seen: () => JSON.parse(fs.readFileSync(`${file}.json`, "utf8")) as { args: string[]; stdin: string } };
}
const call = { system: "sys", prompt: "hello", schema: z.object({ ok: z.boolean() }) };
const opts = (bin: string) => ({ bin, model: "haiku", ignoreUserSettings: true });

beforeAll(() => void fs.mkdirSync(dir, { recursive: true }));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("runClaude", () => {
  it("asks for no tools and returns the structured answer", async () => {
    const cli = fakeClaude({ structured_output: { ok: true } });
    expect(await runClaude(call, opts(cli.bin))).toEqual({ ok: true });
    const { args, stdin } = cli.seen();
    expect(args).not.toContain("--restricted");
    expect(args[args.indexOf("--tools") + 1]).toBe("");
    expect(args[args.indexOf("--model") + 1]).toBe("haiku");
    expect(stdin).toBe("hello");
  });

  it("confines the file tools to the given folders", async () => {
    const cli = fakeClaude({ structured_output: { ok: true } });
    await runClaude({ ...call, tools: ["Read"], addDirs: [os.tmpdir()] }, opts(cli.bin));
    const { args } = cli.seen();
    expect(args).toContain("--restricted");
    expect(args[args.indexOf("--add-dir") + 1]).toBe(os.tmpdir());
    expect(args.join(" ")).not.toContain("dangerously");
  });

  it("reports an expired login with the command that fixes it", async () => {
    const cli = fakeClaude({ is_error: true, subtype: "success", result: "Failed to authenticate. API Error: 401" }, 1);
    const p = runClaude(call, opts(cli.bin));
    await expect(p).rejects.toThrow(/^Claude error: Failed to authenticate.*claude auth login/);
    await expect(p).rejects.toBeInstanceOf(ClaudeError);
    await expect(p).rejects.toBeInstanceOf(AssistantError);
    await expect(p).rejects.toMatchObject({ kind: "login" });
  });

  it("never takes words in an answer for a login problem", async () => {
    const strict = { ...call, schema: z.object({ ok: z.literal("401 not logged in") }) };
    const mismatch = runClaude(strict, opts(fakeClaude({ structured_output: { ok: "sign in again" } }).bin));
    await expect(mismatch).rejects.toThrow(/401 not logged in/);
    await expect(mismatch).rejects.toMatchObject({ kind: "answer" });
    await expect(runClaude(call, opts(fakeClaude("401 not logged in").bin))).rejects.toMatchObject({ kind: "answer" });
    await expect(runClaude(call, opts(fakeClaude({ is_error: true, result: "overloaded" }).bin))).rejects.toMatchObject({ kind: "other" });
  });

  it("starts every error with the name of the assistant", async () => {
    const cli = fakeClaude({ structured_output: { ok: "yes" } });
    await expect(runClaude(call, opts(cli.bin))).rejects.toThrow(/^Claude /);
    await expect(runClaude(call, opts("/tidak/ada/claude"))).rejects.toThrow(/^Claude CLI not found/);
  });

  it("handles every kind of bad answer without crashing", async () => {
    const raw = (out: string, exit = 0) => {
      const file = path.join(dir, `raw-${Math.random().toString(36).slice(2)}`);
      fs.writeFileSync(file, `#!/bin/sh\ncat >/dev/null\ncat <<'EOF'\n${out}\nEOF\nexit ${exit}\n`, { mode: 0o755 });
      return runClaude(call, opts(file));
    };
    const answer = '{"structured_output":{"ok":true}}';
    expect(await raw(`A new version is available {2.1}\n${answer}`)).toEqual({ ok: true });
    expect(await raw(`{"result":"Here it is: {\\"ok\\":true} Good luck"}`)).toEqual({ ok: true });
    await expect(raw("")).rejects.toThrow("Claude gave an empty answer");
    for (const out of ["null", "[]", '{"structured_output":', '{"structured_output":{"ok":"maybe"}}', '{"result":""}', "{}"]) {
      await expect(raw(out)).rejects.toMatchObject({ kind: "answer", message: expect.stringMatching(/^Claude /) });
    }
    await expect(raw('{"is_error":true,"result":null}')).rejects.toMatchObject({ kind: "other" });
    // Plain text after a failed exit is the CLI talking, not an answer.
    await expect(raw("Not logged in. Please run /login", 1)).rejects.toMatchObject({ kind: "login", message: expect.stringMatching(/^Claude CLI exited 1: Not logged in/) });
  });

  it("leaves the model out when the field in Settings is empty", async () => {
    const cli = fakeClaude({ structured_output: { ok: true } });
    await runClaude(call, { ...opts(cli.bin), model: " " });
    expect(cli.seen().args).not.toContain("--model");
  });
});
