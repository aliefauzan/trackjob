import { spawn } from "node:child_process";
import type { z } from "zod";

/** What every assistant CLI adapter shares: the call, the errors, and running the process. */

export interface AssistantCall<T extends z.ZodType> {
  system: string;
  prompt: string;
  schema: T;
  model?: string;
  /** Built-in tools the assistant may use, e.g. ["WebSearch", "WebFetch"]. Default: none. */
  tools?: string[];
  timeoutMs?: number;
  /** Local folders the call may read (e.g. the portfolio data). */
  addDirs?: string[];
}

/** Messages start with the assistant's short name ("Codex error: …"): the tasks table keeps only the text. */
export class AssistantError extends Error {}

export const DEFAULT_TIMEOUT_MS = 300_000;

/** The login is missing, expired or revoked: the user has to sign in again. */
export function isLoginError(message: string): boolean {
  return /401|authenticat|not logged in|logged out|revoked|sign in again/i.test(message);
}

/** Every following call would fail the same way, so a queue should stop instead of trying each job. */
export function blocksEveryCall(message: string): boolean {
  return isLoginError(message) || /CLI not found|not enabled for background work/.test(message);
}

/** Runs one CLI to its end. Rejects when it cannot start or takes too long; the caller judges the exit code. */
export function runCli(o: {
  label: string;
  bin: string;
  args: string[];
  stdin?: string;
  cwd: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  installHint: string;
}): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(o.bin, o.args, { cwd: o.cwd, env: o.env ?? process.env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new AssistantError(`${o.label} CLI timed out after ${Math.round(o.timeoutMs / 1000)}s`));
    }, o.timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      const missing = (e as NodeJS.ErrnoException).code === "ENOENT";
      reject(new AssistantError(missing ? `${o.label} CLI not found ("${o.bin}"). ${o.installHint}` : `${o.label} CLI did not start: ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
    // A CLI that is logged out can exit before it reads a long prompt; its own message is the useful one.
    child.stdin.on("error", () => {});
    child.stdin.end(o.stdin ?? "");
  });
}
