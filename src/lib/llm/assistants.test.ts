import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const m = vi.hoisted(() => ({
  dir: `${process.env.TMPDIR || "/tmp"}/trackjob-assistants-${process.pid}`,
  llm: {} as Record<string, unknown>,
  /** The `assistant_status` row, and how often it was written. */
  status: {} as Record<string, unknown>,
  writes: 0,
  dbDown: false,
}));
vi.mock("../auth", () => ({ currentOwnerId: async () => "owner-1" }));
vi.mock("../db", () => ({
  DATA_DIR: m.dir,
  getDb: () => async (strings: TemplateStringsArray, ...values: string[]) => {
    if (m.dbDown) throw new Error("db gone");
    if (strings[0].includes("insert into settings")) {
      m.writes++;
      Object.assign(m.status, JSON.parse(values.at(-1)!));
      return [];
    }
    return Object.keys(m.status).length ? [{ value: JSON.stringify(m.status) }] : [];
  },
}));
vi.mock("../settings", async () => {
  const { llmConfigSchema } = await vi.importActual<typeof import("../config")>("../config");
  return { getConfig: async () => llmConfigSchema.parse(m.llm), safeJson: (t?: string) => (t ? JSON.parse(t) : null) };
});

import { llmConfigSchema } from "../config";
import { activeAssistant, checkAssistant, lastAssistantStatus, modelFor, runAssistant } from "./assistants";

// These start real programs, which is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const call = { system: "sys", prompt: "hello", schema: z.object({ ok: z.boolean() }) };

/** A fake `claude` that writes its arguments to <file>.args and answers {ok:true}. */
function fakeClaude() {
  const file = path.join(m.dir, "claude");
  fs.writeFileSync(file, `#!/bin/sh\nprintf '%s\\n' "$@" > "$0.args"\ncat >/dev/null\necho '{"structured_output":{"ok":true}}'\n`, { mode: 0o755 });
  return { bin: file, args: () => fs.readFileSync(`${file}.args`, "utf8").split("\n") };
}

beforeAll(() => void fs.mkdirSync(m.dir, { recursive: true }));
afterAll(() => fs.rmSync(m.dir, { recursive: true, force: true }));
beforeEach(() => void Object.assign(m, { llm: {}, status: {}, writes: 0, dbDown: false }));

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

/** A fake CLI: `status` is the shell code for its login-status command, `work` for a real call. */
function fakeCli(name: string, status: string, work: string) {
  const file = path.join(m.dir, name);
  fs.rmSync(`${file}.worked`, { force: true });
  fs.writeFileSync(file, `#!/bin/sh\ncase "$1 $2" in "auth status"|"login status"|"--version ") ${status};; *) touch "$0.worked"; cat >/dev/null; ${work};; esac\n`, { mode: 0o755 });
  return { bin: file, worked: () => fs.existsSync(`${file}.worked`) };
}
const CLAUDE_OK = `echo '{"structured_output":{"ok":true}}'`;

describe("checkAssistant", () => {
  it("does not believe a CLI that says it is logged in while its token is revoked", async () => {
    const cli = fakeCli("codex-revoked", "echo 'Logged in using ChatGPT'", "echo 'ERROR: your refresh token was revoked' >&2; exit 1");
    m.llm = { codexCliPath: cli.bin };
    expect(await checkAssistant("codex")).toMatchObject({ state: "login", detail: expect.stringContaining("codex login") });
    expect(await lastAssistantStatus("codex")).toMatchObject({ state: "login" });
  });

  it("believes a CLI that says it is logged out, without calling the AI", async () => {
    for (const [i, status] of ["echo 'Not logged in'", "exit 1", `echo '{"loggedIn": false}'`].entries()) {
      const cli = fakeCli(`claude-out-${i}`, status, CLAUDE_OK);
      m.llm = { cliPath: cli.bin };
      expect((await checkAssistant("claude")).state).toBe("login");
      expect(cli.worked()).toBe(false);
    }
  });

  it("runs the CLI in a private folder, not in the shared temp folder", async () => {
    const planted = path.join(m.dir, "tmp");
    fs.mkdirSync(planted, { recursive: true });
    fs.writeFileSync(path.join(planted, "AGENTS.md"), "planted");
    vi.stubEnv("TMPDIR", planted);
    const cli = fakeCli("codex-cwd", 'ls -a | wc -l > "$0.files"; pwd > "$0.cwd"; exit 1', "exit 0");
    m.llm = { codexCliPath: cli.bin };
    await checkAssistant("codex");
    const cwd = fs.readFileSync(`${cli.bin}.cwd`, "utf8").trim();
    expect(path.basename(path.dirname(cwd))).toBe("tmp");
    expect(Number(fs.readFileSync(`${cli.bin}.files`, "utf8"))).toBe(2); // "." and ".."
    expect(fs.existsSync(cwd)).toBe(false);
  });

  it("is connected only after a real answer", async () => {
    const cli = fakeCli("claude-ok", "echo ok", CLAUDE_OK);
    m.llm = { cliPath: cli.bin };
    expect((await checkAssistant("claude")).state).toBe("connected");
    expect(cli.worked()).toBe(true);
  });

  it("reports a CLI that is not installed, and any other failure as an error", async () => {
    m.llm = { antigravityCliPath: "/tidak/ada/agy", cliPath: fakeCli("claude-limit", "echo ok", `echo '{"is_error":true,"result":"usage limit reached"}'`).bin };
    expect((await checkAssistant("antigravity")).state).toBe("missing");
    expect(await checkAssistant("claude")).toMatchObject({ state: "error", detail: "Claude error: usage limit reached" });
  });

  it("says that Antigravity is off for background work even when it is installed", async () => {
    vi.stubEnv("TRACKJOB_ALLOW_ANTIGRAVITY", "");
    const cli = fakeCli("agy-installed", "echo 1.5.14", "exit 0");
    m.llm = { antigravityCliPath: cli.bin };
    expect(await checkAssistant("antigravity")).toMatchObject({ state: "error", kind: "disabled", detail: expect.stringContaining("not enabled for background work") });
    expect(cli.worked()).toBe(false);
  });
});

describe("stored status", () => {
  const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

  it("is written once for many calls, and again after 10 minutes", async () => {
    m.llm = { cliPath: fakeClaude().bin };
    for (let i = 0; i < 4; i++) await runAssistant("light", call);
    expect(m.writes).toBe(1);
    m.status.claude = { state: "connected", detail: "", at: at(11) };
    await runAssistant("light", call);
    expect(m.writes).toBe(2);
  });

  it("changes as soon as a call finds the login expired, and ignores other failures", async () => {
    m.status.claude = { state: "connected", detail: "", at: at(1) };
    m.llm = { cliPath: fakeCli("claude-slow", "", `echo '{"is_error":true,"result":"overloaded"}'`).bin };
    await expect(runAssistant("light", call)).rejects.toThrow("overloaded");
    expect(await lastAssistantStatus("claude")).toMatchObject({ state: "connected" });
    m.llm = { cliPath: fakeCli("claude-expired", "", `echo '{"is_error":true,"result":"Failed to authenticate"}'`).bin };
    await expect(runAssistant("light", call)).rejects.toThrow("Failed to authenticate");
    expect(await lastAssistantStatus("claude")).toMatchObject({ state: "login" });
  });

  it("does not become 'login' because of words in an answer", async () => {
    m.status.claude = { state: "connected", detail: "", at: at(1) };
    m.llm = { cliPath: fakeCli("claude-mismatch", "echo ok", `echo '{"structured_output":{"ok":"x"}}'`).bin };
    const quoting = { ...call, schema: z.object({ ok: z.literal("401 not logged in") }) };
    await expect(runAssistant("light", quoting)).rejects.toThrow("401 not logged in");
    expect(await lastAssistantStatus("claude")).toMatchObject({ state: "connected" });
    expect(m.writes).toBe(0);
  });

  it("never loses an answer because the status could not be saved", async () => {
    m.llm = { cliPath: fakeClaude().bin };
    m.dbDown = true;
    expect(await runAssistant("light", call)).toEqual({ ok: true });
  });

  it("shows the result of a check even when it could not be stored", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    m.llm = { cliPath: fakeClaude().bin };
    m.dbDown = true;
    expect(await checkAssistant("claude")).toMatchObject({ state: "connected" });
  });

  it("is null before the first check", async () => {
    expect(await lastAssistantStatus("codex")).toBeNull();
  });
});

describe("activeAssistant", () => {
  it("is null when Settings sends that work to an API", async () => {
    m.llm = { assistant: "codex", lightweightProvider: "openai_compatible" };
    expect(await activeAssistant("light")).toBeNull();
    expect(await activeAssistant("writing")).toBe("codex");
  });
});
