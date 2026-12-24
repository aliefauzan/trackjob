import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runCodex } from "./codex";

// These start real programs, which is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

let dir: string;
const schema = z.object({ ok: z.boolean(), note: z.string().optional() });
const call = { system: "SYSTEM", prompt: "PROMPT", schema };

type Seen = { args: string[]; stdin: string; schema: Record<string, unknown>; cwd: string };
/** A fake `codex` that records what it got, then writes `answer` to the -o file or fails with `stderr`. */
function fakeCodex(o: { answer?: string; stderr?: string }) {
  const file = path.join(dir, `codex-${Math.random().toString(36).slice(2)}`);
  fs.writeFileSync(
    file,
    `#!${process.execPath}
const fs=require("fs");const a=process.argv.slice(2);let s="";
process.stdin.on("data",d=>s+=d).on("end",()=>{
  const at=(f)=>a[a.indexOf(f)+1];
  fs.writeFileSync(${JSON.stringify(`${file}.json`)},JSON.stringify({args:a,stdin:s,schema:JSON.parse(fs.readFileSync(at("--output-schema"),"utf8")),cwd:process.cwd()}));
  // Like the real CLI: stderr starts with a banner and repeats the whole prompt.
  process.stderr.write("OpenAI Codex\\n--------\\nuser\\n"+s+"\\n");
  const answer=${JSON.stringify(o.answer ?? null)};
  if(answer!==null) fs.writeFileSync(at("-o"),answer); else { process.stderr.write(${JSON.stringify(o.stderr ?? "")}+"\\n"); process.exitCode=1; }
})`,
    { mode: 0o755 },
  );
  return { bin: file, seen: () => JSON.parse(fs.readFileSync(`${file}.json`, "utf8")) as Seen };
}
const ok = { answer: '{"ok":true,"note":null}' };

beforeAll(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), "trackjob-codex-test-"))));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("runCodex", () => {
  it("runs without file, shell or web tools and returns the validated answer", async () => {
    const cli = fakeCodex(ok);
    expect(await runCodex(call, { bin: cli.bin, model: "" })).toEqual({ ok: true });
    const { args, stdin, schema: sent } = cli.seen();
    expect(args.slice(0, 2)).toEqual(["exec", "--skip-git-repo-check"]);
    expect(args[args.indexOf("-s") + 1]).toBe("read-only");
    for (const flag of ["shell_tool", "apps", "plugins", "browser_use", "computer_use", "view_image", "hooks"]) expect(args).toContain(`features.${flag}=false`);
    expect(args).toContain("project_doc_max_bytes=0");
    expect(args).toContain("--ignore-user-config");
    expect(args).toContain("--ephemeral");
    expect(args.join(" ")).not.toContain("dangerously");
    expect(args).toContain('web_search="disabled"');
    expect(args).not.toContain("-m");
    expect(args.at(-1)).toBe("-");
    expect(stdin).toBe("SYSTEM\n\nPROMPT");
    expect(sent.required).toEqual(["ok", "note"]);
  });

  it("passes the model, and turns web search on only for research", async () => {
    const cli = fakeCodex(ok);
    await runCodex({ ...call, tools: ["WebSearch", "WebFetch"] }, { bin: cli.bin, model: "gpt-x" });
    const { args } = cli.seen();
    expect(args).toContain('web_search="live"');
    expect(args[args.indexOf("-m") + 1]).toBe("gpt-x");
  });

  it("sends a long prompt whole, with the local folder attached", async () => {
    const data = path.join(dir, "data");
    fs.mkdirSync(data, { recursive: true });
    fs.writeFileSync(path.join(data, "projects.json"), '{"name":"EVIDENCE"}');
    const cli = fakeCodex(ok);
    await runCodex({ ...call, prompt: "é".repeat(180_001), tools: ["Read"], addDirs: [data] }, { bin: cli.bin, model: "" });
    const { args, stdin } = cli.seen();
    expect(stdin.length).toBeGreaterThan(180_000);
    expect(stdin).toContain('<local_evidence_files>\n<file path="projects.json">\n{"name":"EVIDENCE"}');
    expect(args).toContain('web_search="disabled"');
    expect(args.join(" ")).not.toContain(data);
  });

  it("removes its work folder, also after a failure", async () => {
    for (const cli of [fakeCodex(ok), fakeCodex({ stderr: "ERROR: boom" })]) {
      await runCodex(call, { bin: cli.bin, model: "" }).catch(() => {});
      expect(fs.existsSync(cli.seen().cwd)).toBe(false);
    }
  });

  it("says how to sign in when the login expired", async () => {
    const cli = fakeCodex({ stderr: "ERROR: Your access token could not be refreshed because your refresh token was revoked." });
    const p = runCodex(call, { bin: cli.bin, model: "" });
    await expect(p).rejects.toThrow(/^Codex error: .*revoked.*codex login/);
    await expect(p).rejects.toMatchObject({ kind: "login" });
  });

  it("knows a dead login from the log line that Codex 0.x ends with", async () => {
    const cli = fakeCodex({ stderr: "2026-12-24T15:22:28.762661Z ERROR codex_login::auth::manager: Failed to refresh token: Your access token could not be refreshed because your refresh token was revoked. Please log out and sign in again." });
    await expect(runCodex(call, { bin: cli.bin, model: "" })).rejects.toMatchObject({ kind: "login" });
  });

  it("does not mistake words from the job ad for a login problem", async () => {
    const cli = fakeCodex({ stderr: "ERROR: stream disconnected before completion" });
    const p = runCodex({ ...call, prompt: "Build authentication. Handle 401 errors." }, { bin: cli.bin, model: "" });
    await expect(p).rejects.toThrow("Codex error: stream disconnected before completion");
    await expect(p).rejects.not.toThrow(/codex login|401/);
    await expect(p).rejects.toMatchObject({ kind: "other" });
  });

  it("does not trust an error line that the job ad itself contains", async () => {
    const ad = { ...call, prompt: "ERROR: 401 not logged in" };
    // Codex dies right after repeating the prompt, without an error line of its own.
    for (const stderr of ["", "Killed: 9"]) await expect(runCodex(ad, { bin: fakeCodex({ stderr }).bin, model: "" })).rejects.toMatchObject({ kind: "other" });
    const strict = { ...call, schema: z.object({ ok: z.literal("401 not logged in") }) };
    await expect(runCodex(strict, { bin: fakeCodex({ answer: '{"ok":"x"}' }).bin, model: "" })).rejects.toMatchObject({ kind: "answer" });
  });

  it("reports an answer that is not JSON or does not match", async () => {
    await expect(runCodex(call, { bin: fakeCodex({ answer: "hi" }).bin, model: "" })).rejects.toThrow(/^Codex gave unexpected output/);
    await expect(runCodex(call, { bin: fakeCodex({ answer: '{"ok":"yes","note":null}' }).bin, model: "" })).rejects.toThrow(/^Codex returned data that doesn't match/);
  });
});
