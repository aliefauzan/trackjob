import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const m = vi.hoisted(() => ({ dir: `${process.env.TMPDIR || "/tmp"}/trackjob-assistants-${process.pid}`, llm: {} as Record<string, unknown> }));
vi.mock("../db", () => ({ DATA_DIR: m.dir }));
vi.mock("../settings", async () => {
  const { llmConfigSchema } = await vi.importActual<typeof import("../config")>("../config");
  return { getConfig: async () => llmConfigSchema.parse(m.llm) };
});

import { llmConfigSchema } from "../config";
import { modelFor, runAssistant } from "./assistants";

const call = { system: "sys", prompt: "hello", schema: z.object({ ok: z.boolean() }) };

/** A fake `claude` that writes its arguments to <file>.args and answers {ok:true}. */
function fakeClaude() {
  const file = path.join(m.dir, "claude");
  fs.writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' "$@" > "$0.args"\ncat >/dev/null\necho '{"structured_output":{"ok":true}}'\n`, { mode: 0o755 });
  return { bin: file, args: () => fs.readFileSync(`${file}.args`, "utf8").split("\n") };
}

beforeAll(() => void fs.mkdirSync(m.dir, { recursive: true }));
afterAll(() => fs.rmSync(m.dir, { recursive: true, force: true }));
beforeEach(() => void (m.llm = {}));

describe("modelFor", () => {
  it("never sends a Claude model name to another assistant", () => {
    const llm = llmConfigSchema.parse({ assistant: "codex" });
    expect(modelFor(llm, "light")).toBe("");
    expect(modelFor({ ...llm, assistant: "claude" }, "light")).toBe("haiku");
    expect(modelFor({ ...llm, assistant: "claude" }, "writing")).toBe("sonnet");
    expect(modelFor(llmConfigSchema.parse({ assistant: "codex", assistantModels: { codex: { light: "mini" } } }), "light")).toBe("mini");
  });
});

describe("runAssistant", () => {
  it("runs Claude with the model for the kind of work", async () => {
    const cli = fakeClaude();
    m.llm = { cliPath: cli.bin };
    expect(await runAssistant("light", call)).toEqual({ ok: true });
    expect(cli.args()).toContain("haiku");
    await runAssistant("writing", call);
    expect(cli.args()).toContain("sonnet");
  });

  it("uses the assistant that is active when the call starts", async () => {
    m.llm = { cliPath: fakeClaude().bin };
    await runAssistant("light", call);
    m.llm = { ...m.llm, assistant: "codex", codexCliPath: "/tidak/ada/codex" };
    await expect(runAssistant("light", call)).rejects.toThrow(/^Codex /);
  });

  it("keeps Antigravity off for background work unless it is allowed on purpose", async () => {
    const bin = path.join(m.dir, "agy");
    fs.writeFileSync(bin, `#!/bin/sh\ntouch "$0.ran"\necho '{"status":"SUCCESS","structured_output":{"ok":true}}'\n`, { mode: 0o755 });
    m.llm = { assistant: "antigravity", antigravityCliPath: bin };
    vi.stubEnv("TRACKJOB_ALLOW_ANTIGRAVITY", "");
    await expect(runAssistant("light", call)).rejects.toThrow(
      "Antigravity error: not enabled for background work until its file access can be limited. Use an API key in Settings, or pick Claude Code or Codex.",
    );
    expect(fs.existsSync(`${bin}.ran`)).toBe(false);
    vi.stubEnv("TRACKJOB_ALLOW_ANTIGRAVITY", "1");
    expect(await runAssistant("light", call)).toEqual({ ok: true });
  });
});
