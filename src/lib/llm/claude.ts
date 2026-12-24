import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { DATA_DIR } from "../db";
import { ASSISTANTS } from "./assistant-info";
import { AssistantError, DEFAULT_TIMEOUT_MS, isLoginError, parseJsonObject, runCli, type AssistantCall } from "./cli";

/**
 * Runs Claude through the local Claude Code CLI in headless mode (`claude -p`).
 * The CLI authenticates with whatever you're logged into — normally your
 * Claude subscription — so no API key is needed.
 *
 * --safe-mode keeps your personal hooks, CLAUDE.md, plugins and output styles
 * out of these calls, so generated CVs aren't shaped by your coding setup.
 */

export class ClaudeError extends AssistantError {}

export async function runClaude<T extends z.ZodType>(
  call: AssistantCall<T>,
  o: { bin: string; model: string; ignoreUserSettings: boolean },
): Promise<z.infer<T>> {
  const cwd = path.join(DATA_DIR, "llm-cwd");
  fs.mkdirSync(cwd, { recursive: true });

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
    "--system-prompt",
    call.system,
    "--json-schema",
    JSON.stringify(jsonSchema),
    "--tools",
    tools.join(" "),
    "--permission-prompts",
    "none",
  ];
  const model = (call.model ?? o.model).trim();
  if (model) args.push("--model", model);
  // The prompt holds a job ad from the internet: --restricted keeps the file tools inside the
  // scratch folder and --add-dir, whatever the ad tells the model to read.
  if (tools.length) args.push("--allowedTools", tools.join(" "), "--restricted");
  // Only the (empty) project scope → your user settings.json env/auth overrides don't apply.
  if (o.ignoreUserSettings) args.push("--setting-sources", "project");
  for (const dir of call.addDirs ?? []) args.push("--add-dir", dir);

  const { code, stdout, stderr } = await runCli({
    label: ASSISTANTS.claude.short,
    bin: o.bin,
    args,
    stdin: call.prompt,
    cwd,
    env: sanitizedEnv(),
    timeoutMs: call.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    installHint: `Install Claude Code (${ASSISTANTS.claude.installHint}), then run \`${ASSISTANTS.claude.loginCommand}\`.`,
  });
  const envelope = parseJsonObject(stdout) as { is_error?: boolean; result?: string; structured_output?: unknown; subtype?: string } | null;
  if (!envelope) {
    // With "--output-format json" an answer is always JSON. Plain text after a failed exit is the CLI's own message.
    const own = (stderr.trim() || stdout.trim()).slice(0, 1000);
    if (code !== 0) throw new ClaudeError(`Claude CLI exited ${code}: ${own}`, isLoginError(own) ? "login" : "other");
    throw new ClaudeError(stdout.trim() ? `Claude gave unexpected output: ${stdout.slice(0, 500)}` : "Claude gave an empty answer", "answer");
  }
  if (envelope.is_error) {
    const msg = String(envelope.result ?? "");
    const login = isLoginError(msg);
    const hint = login
      ? ` — run \`${ASSISTANTS.claude.loginCommand}\` in a terminal (or check Pengaturan → Asisten AI → Lanjutan → 'Abaikan setelan Claude di laptop').`
      : "";
    // The CLI reports subtype "success" even for API errors such as an expired login.
    const kind = envelope.subtype && envelope.subtype !== "success" ? ` (${envelope.subtype})` : "";
    throw new ClaudeError(`Claude error${kind}: ${msg.slice(0, 1000)}${hint}`, login ? "login" : envelope.subtype === "error_max_structured_output_retries" ? "answer" : "other");
  }

  const raw = envelope.structured_output ?? parseJsonObject(String(envelope.result ?? ""));
  const parsed = call.schema.safeParse(raw);
  if (!parsed.success) {
    throw new ClaudeError(`Claude returned data that doesn't match the schema: ${parsed.error.message.slice(0, 800)}`, "answer");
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
export function sanitizedEnv(): NodeJS.ProcessEnv {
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
