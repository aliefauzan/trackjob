import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ASSISTANTS } from "./assistant-info";
import { AssistantError, DEFAULT_TIMEOUT_MS, isLoginError, parseJsonObject, runCli, withWorkDir, type AssistantCall } from "./cli";
import { withLocalContext } from "./local-context";
import { dropNulls, toStrictSchema } from "./strict-schema";

/**
 * Runs Codex headless (`codex exec`) with the login of the Codex CLI.
 *
 * The prompt holds a job ad from the internet, so Codex must have no tool that reads files.
 * `-s read-only` is not enough: that mode still reads every file on the disk. Turning off the
 * shell is not enough either: `view_image` hands any local file to the model.
 * The rest keeps your own setup (config, hooks, skills) out of generated documents.
 */
const LOCKED_DOWN = [
  "features.shell_tool=false",
  "features.view_image=false",
  "features.apps=false",
  "features.plugins=false",
  "features.browser_use=false",
  "features.computer_use=false",
  "features.hooks=false",
  "skills.include_instructions=false",
  "project_doc_max_bytes=0",
].flatMap((setting) => ["-c", setting]);

export async function runCodex<T extends z.ZodType>(call: AssistantCall<T>, o: { bin: string; model: string }): Promise<z.infer<T>> {
  const { short, loginCommand, installHint } = ASSISTANTS.codex;
  const jsonSchema: Record<string, unknown> = z.toJSONSchema(call.schema, { io: "output", target: "draft-7" });
  const web = (call.tools ?? []).some((tool) => tool === "WebSearch" || tool === "WebFetch");
  const stdin = `${call.system}\n\n${withLocalContext(call.prompt, call.addDirs)}`;
  return withWorkDir(async (cwd) => {
    const schemaFile = path.join(cwd, "schema.json");
    const answerFile = path.join(cwd, "answer.json");
    fs.writeFileSync(schemaFile, JSON.stringify(toStrictSchema(jsonSchema)));
    const args = ["exec", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config", "-s", "read-only", ...LOCKED_DOWN];
    args.push("-c", `web_search="${web ? "live" : "disabled"}"`);
    if (o.model) args.push("-m", o.model);
    args.push("--output-schema", schemaFile, "-o", answerFile, "-");

    const { code, stderr } = await runCli({
      label: short,
      bin: o.bin,
      args,
      stdin,
      cwd,
      timeoutMs: call.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      installHint: `Install it (${installHint}), then run \`${loginCommand}\`.`,
    });
    const answer = fs.existsSync(answerFile) ? fs.readFileSync(answerFile, "utf8").trim() : "";
    if (code !== 0 || !answer) {
      const { text, own } = lastError(stderr, stdin);
      const login = code !== 0 && own && isLoginError(text);
      throw new AssistantError(`${short} error: ${text}${login ? ` — run \`${loginCommand}\` in a terminal.` : ""}`, login ? "login" : "other");
    }

    const raw = parseJsonObject(answer);
    if (!raw) throw new AssistantError(`${short} gave unexpected output: ${answer.slice(0, 500)}`, "answer");
    const parsed = call.schema.safeParse(dropNulls(raw, jsonSchema));
    if (!parsed.success) throw new AssistantError(`${short} returned data that doesn't match the schema: ${parsed.error.message.slice(0, 800)}`, "answer");
    return parsed.data;
  });
}

/**
 * Codex repeats the whole prompt on stderr and ends a failed run with its own "ERROR: …" line, or with
 * a log line of its login part ("2026-12-24T15:22:28Z ERROR codex_login::…").
 * `own` is true only for such a line: without it, the text may come from the prompt.
 */
function lastError(stderr: string, prompt: string): { text: string; own: boolean } {
  const line = stderr.replace(prompt.trim(), () => "").trimEnd().split("\n").at(-1)?.trim() || "no answer";
  const own = /^(error:|\d{4}-\d\d-\d\dT\S+\s+ERROR\s+codex_login\S*:)\s*/i;
  return { text: line.replace(own, "").slice(0, 1000), own: own.test(line) };
}
