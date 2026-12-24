import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

/**
 * Why a call failed. Adapters set it only from signals the CLI itself gives: a process that does not
 * start, its error envelope, or its stderr after a failed exit. Never from an answer, a schema
 * mismatch or an echoed prompt: those can quote a job ad, and an ad must not steer the queue.
 */
export type AssistantErrorKind = "login" | "missing" | "disabled" | "timeout" | "other";

/** Messages start with the assistant's short name ("Codex error: …"): the tasks table keeps only the text. */
export class AssistantError extends Error {
  constructor(
    message: string,
    readonly kind: AssistantErrorKind = "other",
  ) {
    super(message);
  }
}

export const DEFAULT_TIMEOUT_MS = 300_000;

/**
 * Does this text say that the login is missing, expired or revoked? Use it on the CLI's own error
 * text, or to word a message. To decide what to do next, use `AssistantError.kind`.
 */
export function isLoginError(message: string): boolean {
  return /\b401\b|authenticat|not logged in|logged out|revoked|sign in again/i.test(message);
}

/** Every following call would fail the same way, so a queue should stop instead of trying each job. */
export function blocksEveryCall(e: unknown): boolean {
  return e instanceof AssistantError && ["login", "missing", "disabled"].includes(e.kind);
}

/** Runs `work` in a new empty folder that only this user can open: a CLI reads project settings from its working folder. */
export async function withWorkDir<T>(work: (cwd: string) => Promise<T>): Promise<T> {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "trackjob-ai-"));
  try {
    return await work(cwd);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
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
      reject(new AssistantError(`${o.label} CLI timed out after ${Math.round(o.timeoutMs / 1000)}s`, "timeout"));
    }, o.timeoutMs);
    child.stdout.setEncoding("utf8").on("data", (d) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d) => (stderr += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      const missing = (e as NodeJS.ErrnoException).code === "ENOENT";
      reject(missing ? new AssistantError(`${o.label} CLI not found ("${o.bin}"). ${o.installHint}`, "missing") : new AssistantError(`${o.label} CLI did not start: ${e.message}`));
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
