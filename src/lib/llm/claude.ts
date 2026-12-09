import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { DATA_DIR } from "../db";
import { getConfig } from "../settings";

/**
 * Runs Claude through the local Claude Code CLI in headless mode (`claude -p`).
 * The CLI authenticates with whatever you're logged into — normally your
 * Claude subscription — so no API key is needed.
 *
 * --safe-mode keeps your personal hooks, CLAUDE.md, plugins and output styles
 * out of these calls, so generated CVs aren't shaped by your coding setup.
 */

export interface ClaudeCall<T extends z.ZodType> {
  system: string;
  prompt: string;
  schema: T;
  model?: string;
  /** Built-in tools Claude may use, e.g. ["WebSearch", "WebFetch"]. Default: none. */
  tools?: string[];
  timeoutMs?: number;
  /** Lets the CLI read local files (e.g. an uploaded PDF CV). */
  addDirs?: string[];
}

export class ClaudeError extends Error {}

const SCRATCH_DIR = path.join(DATA_DIR, "llm-cwd");

export async function runClaude<T extends z.ZodType>(call: ClaudeCall<T>): Promise<z.infer<T>> {
  const llm = await getConfig("llm");
  fs.mkdirSync(SCRATCH_DIR, { recursive: true });

  // The CLI's validator only knows draft-07; drop the $schema marker entirely.
  const jsonSchema: Record<string, unknown> = z.toJSONSchema(call.schema, { io: "output", target: "draft-7" });
  delete jsonSchema.$schema;
  const tools = call.tools ?? [];
  const args = [
    "-p",
    "--safe-mode",
    "--no-session-persistence",
    "--output-format",
    "json",
    "--model",
    call.model ?? llm.writingModel,
    "--system-prompt",
    call.system,
    "--json-schema",
    JSON.stringify(jsonSchema),
    "--tools",
    tools.join(" "),
    "--permission-prompts",
    "none",
  ];
  if (tools.length) args.push("--allowedTools", tools.join(" "));
  // Only the (empty) project scope → your user settings.json env/auth overrides don't apply.
  if (llm.ignoreUserSettings) args.push("--setting-sources", "project");
  for (const dir of call.addDirs ?? []) args.push("--add-dir", dir);

  const env = sanitizedEnv();

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(llm.cliPath, args, { cwd: SCRATCH_DIR, env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new ClaudeError(`Claude CLI timed out after ${Math.round((call.timeoutMs ?? 300_000) / 1000)}s`));
    }, call.timeoutMs ?? 300_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(
        new ClaudeError(
          (e as NodeJS.ErrnoException).code === "ENOENT"
            ? `Claude CLI not found ("${llm.cliPath}"). Install Claude Code and run \`claude\` once to log in.`
            : e.message,
        ),
      );
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out.trim()) reject(new ClaudeError(`Claude CLI exited ${code}: ${err.slice(0, 1000)}`));
      else resolve(out);
    });
    child.stdin.end(call.prompt);
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown; subtype?: string };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new ClaudeError(`Unexpected Claude CLI output: ${stdout.slice(0, 500)}`);
  }
  if (envelope.is_error) {
    const msg = String(envelope.result ?? "");
    const hint = /401|authenticate/i.test(msg)
      ? " — run `claude` in a terminal and log in with your Claude account (or check Settings → AI → 'Ignore ~/.claude/settings.json')."
      : "";
    // The CLI reports subtype "success" even for API errors such as an expired login.
    const kind = envelope.subtype && envelope.subtype !== "success" ? ` (${envelope.subtype})` : "";
    throw new ClaudeError(`Claude error${kind}: ${msg.slice(0, 1000)}${hint}`);
  }

  const raw = envelope.structured_output ?? extractJson(envelope.result ?? "");
  const parsed = call.schema.safeParse(raw);
  if (!parsed.success) {
    throw new ClaudeError(`Claude returned data that doesn't match the schema: ${parsed.error.message.slice(0, 800)}`);
  }
  return parsed.data;
}

/**
 * If TrackJob was started from inside a Claude Code session (e.g. the desktop
 * app's terminal), that session's own credentials and markers are in the
 * environment. Passing them on makes the child CLI authenticate as the parent
 * session instead of with your normal login, so strip them.
 * Set TRACKJOB_KEEP_CLAUDE_ENV=1 to opt out.
 */
function sanitizedEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  if (!env.CLAUDECODE || env.TRACKJOB_KEEP_CLAUDE_ENV === "1") {
    delete env.CLAUDECODE;
    return env;
  }
  for (const key of Object.keys(env)) {
    if (key === "CLAUDECODE" || key.startsWith("CLAUDE_CODE_") || key === "CLAUDE_AGENT_SDK_VERSION" || key === "CLAUDE_PID") {
      delete env[key];
    }
  }
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.ANTHROPIC_BASE_URL;
  delete env.ANTHROPIC_MODEL;
  return env;
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1);
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}
