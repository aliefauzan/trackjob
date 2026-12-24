import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { ASSISTANTS } from "./assistant-info";
import { AssistantError, DEFAULT_TIMEOUT_MS, isLoginError, parseJsonObject, runCli, withWorkDir, type AssistantCall } from "./cli";
import { withLocalContext } from "./local-context";

/** Longer prompts go through a file: a single argument is limited to 128 KB on Linux. */
const MAX_PROMPT_BYTES = 100_000;

/**
 * Runs Antigravity headless (`agy -p`). Written from
 * https://antigravity.google/docs/cli/headless/ and not yet tried with the real CLI.
 * `--sandbox` limits commands, not reading files, so `runAssistant` keeps this adapter off.
 */
export async function runAntigravity<T extends z.ZodType>(call: AssistantCall<T>, o: { bin: string; model: string }): Promise<z.infer<T>> {
  const { short, loginCommand, installHint } = ASSISTANTS.antigravity;
  const jsonSchema: Record<string, unknown> = z.toJSONSchema(call.schema, { io: "output", target: "draft-7" });
  delete jsonSchema.$schema;
  return withWorkDir(async (cwd) => {
    const schemaFile = path.join(cwd, "schema.json");
    fs.writeFileSync(schemaFile, JSON.stringify(jsonSchema));
    let prompt = `${call.system}\n\n${withLocalContext(call.prompt, call.addDirs)}`;
    if (Buffer.byteLength(prompt) > MAX_PROMPT_BYTES) {
      fs.writeFileSync(path.join(cwd, "prompt.md"), prompt);
      prompt = "Read prompt.md in this folder and follow it.";
    }
    const args = ["-p", prompt, "--output-format", "json", "--json-schema", schemaFile, "--sandbox"];
    if (o.model) args.push("--model", o.model);

    const { code, stdout, stderr } = await runCli({
      label: short,
      bin: o.bin,
      args,
      cwd,
      timeoutMs: call.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      installHint: `Install it (${installHint}), then run \`${loginCommand}\` once to sign in.`,
    });
    /** `msg` is the CLI's own error text: its envelope, or stderr after a failed exit. */
    const fail = (what: string, msg: string) => {
      const login = (code !== 0 || what === "error") && isLoginError(msg);
      return new AssistantError(`${short} ${what}: ${msg.slice(0, 1000)}${login ? ` — run \`${loginCommand}\` in a terminal and sign in.` : ""}`, login ? "login" : "other");
    };
    if (!stdout.trim()) throw fail(`CLI exited ${code}`, stderr.trim());

    const envelope = parseJsonObject(stdout) as { status?: string; error?: string; structured_output?: unknown } | null;
    if (!envelope) throw new AssistantError(`${short} gave unexpected output: ${stdout.slice(0, 500)}`, "answer");
    if (envelope.status !== "SUCCESS") throw fail("error", envelope.error || envelope.status || "no status");
    const parsed = call.schema.safeParse(envelope.structured_output);
    if (!parsed.success) throw new AssistantError(`${short} returned data that doesn't match the schema: ${parsed.error.message.slice(0, 800)}`, "answer");
    return parsed.data;
  });
}
