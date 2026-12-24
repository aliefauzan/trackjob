import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { runAntigravity } from "./antigravity";

// These start real programs, which is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

let dir: string;
const call = { system: "SYSTEM", prompt: "PROMPT", schema: z.object({ ok: z.boolean(), score: z.number() }) };

type Seen = { args: string[]; schema: Record<string, unknown>; promptMd: string | null; cwd: string };
/** A fake `agy` that records what it got and prints `output` (the documented headless JSON). */
function fakeAgy(output: unknown, exit = 0) {
  const file = path.join(dir, `agy-${Math.random().toString(36).slice(2)}`);
  fs.writeFileSync(
    file,
    `#!${process.execPath}
const fs=require("fs");const a=process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(`${file}.json`)},JSON.stringify({args:a,schema:JSON.parse(fs.readFileSync(a[a.indexOf("--json-schema")+1],"utf8")),promptMd:fs.existsSync("prompt.md")?fs.readFileSync("prompt.md","utf8"):null,cwd:process.cwd()}));
process.stdout.write(${JSON.stringify(typeof output === "string" ? output : JSON.stringify(output))});process.exitCode=${exit};`,
    { mode: 0o755 },
  );
  return { bin: file, seen: () => JSON.parse(fs.readFileSync(`${file}.json`, "utf8")) as Seen };
}
const good = { status: "SUCCESS", structured_output: { ok: true, score: 7 } };

beforeAll(() => void (dir = fs.mkdtempSync(path.join(os.tmpdir(), "trackjob-agy-test-"))));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("runAntigravity", () => {
  it("runs sandboxed and reads the structured answer", async () => {
    const cli = fakeAgy(good);
    expect(await runAntigravity(call, { bin: cli.bin, model: "" })).toEqual({ ok: true, score: 7 });
    const { args, schema, promptMd, cwd } = cli.seen();
    expect(args[args.indexOf("-p") + 1]).toBe("SYSTEM\n\nPROMPT");
    expect(args[args.indexOf("--output-format") + 1]).toBe("json");
    expect(args).toContain("--sandbox");
    expect(args).not.toContain("--model");
    expect(args.join(" ")).not.toContain("--dangerously-skip-permissions");
    expect(schema.required).toEqual(["ok", "score"]);
    expect(promptMd).toBeNull();
    expect(fs.existsSync(cwd)).toBe(false);
  });

  it("passes the model when one is set", async () => {
    const cli = fakeAgy(good);
    await runAntigravity(call, { bin: cli.bin, model: "gemini-x" });
    const { args } = cli.seen();
    expect(args[args.indexOf("--model") + 1]).toBe("gemini-x");
  });

  it("sends a long prompt whole through a file", async () => {
    const data = path.join(dir, "data");
    fs.mkdirSync(data, { recursive: true });
    fs.writeFileSync(path.join(data, "a.md"), "EVIDENCE");
    const cli = fakeAgy(good);
    await runAntigravity({ ...call, prompt: "x".repeat(180_001), addDirs: [data] }, { bin: cli.bin, model: "" });
    const { args, promptMd } = cli.seen();
    expect(args[args.indexOf("-p") + 1]).toBe("Read prompt.md in this folder and follow it.");
    expect(promptMd!.length).toBeGreaterThan(180_000);
    expect(promptMd).toMatch(/^SYSTEM\n\nx+/);
    expect(promptMd).toContain("EVIDENCE");
  });

  it("says how to sign in when the login is missing", async () => {
    for (const exit of [0, 1]) {
      const cli = fakeAgy({ status: "ERROR", error: "authentication required" }, exit);
      const p = runAntigravity(call, { bin: cli.bin, model: "" });
      await expect(p).rejects.toThrow(/^Antigravity error: authentication required.*`agy`/);
      await expect(p).rejects.toMatchObject({ kind: "login" });
    }
  });

  it("starts every other error with its name", async () => {
    const run = (cli: { bin: string }) => runAntigravity(call, { bin: cli.bin, model: "" });
    await expect(run(fakeAgy({ status: "TIMEOUT", error: "" }))).rejects.toThrow("Antigravity error: TIMEOUT");
    await expect(run(fakeAgy("not json"))).rejects.toThrow(/^Antigravity gave unexpected output: not json/);
    await expect(run(fakeAgy("", 2))).rejects.toThrow(/^Antigravity CLI exited 2/);
    await expect(run(fakeAgy({ status: "SUCCESS", structured_output: { ok: 1 } }))).rejects.toThrow(/^Antigravity returned data that doesn't match/);
    await expect(run(fakeAgy({ status: "SUCCESS", response: "401 not logged in" }))).rejects.toMatchObject({ kind: "answer" });
    await expect(run({ bin: "/tidak/ada/agy" })).rejects.toThrow(/^Antigravity CLI not found/);
  });
});
