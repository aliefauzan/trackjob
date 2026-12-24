import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { z } from "zod";

export { isLoginError } from "./assistant-info";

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
 * "answer": the CLI did answer, but the answer cannot be used.
 */
export type AssistantErrorKind = "login" | "missing" | "disabled" | "timeout" | "answer" | "other";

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

/** Every following call would fail the same way, so a queue should stop instead of trying each job. */
export function blocksEveryCall(e: unknown): boolean {
  return e instanceof AssistantError && ["login", "missing", "disabled"].includes(e.kind);
}

// --- Processes and folders that must not outlive this process --------------------

const running = new Set<ChildProcess>();
const workDirs = new Set<string>();
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

/** Each CLI leads its own process group: npm wrappers start the real program as a child of their own. */
function stop(child: ChildProcess, signal: NodeJS.Signals) {
  try {
    if (child.pid) process.kill(-child.pid, signal);
  } catch {
    child.kill(signal);
  }
}

function removeDir(dir: string) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  } catch {
    // A CLI that is still ending can write a last file. Leftovers in the temp folder are not worth losing an answer.
  }
}

function cleanUp() {
  for (const child of running) stop(child, "SIGTERM");
  for (const dir of workDirs) removeDir(dir);
}

/** Ctrl+C does not reach the CLI by itself, because of its own process group. */
function onSignal(signal: NodeJS.Signals) {
  // The worker, the hunt and Next.js handle signals themselves and end with process.exit(): "exit" cleans up then.
  if (process.listenerCount(signal) > 1) return;
  cleanUp();
  watch(false);
  process.kill(process.pid, signal);
}

function watch(on: boolean) {
  const change = on ? process.on.bind(process) : process.off.bind(process);
  change("exit", cleanUp);
  for (const signal of SIGNALS) change(signal, onSignal);
}

/** Keeps `item` on the list for as long as it lives; the listeners exist only while a list has something. */
function track<T>(list: Set<T>, item: T): () => void {
  if (!running.size && !workDirs.size) watch(true);
  list.add(item);
  return () => {
    if (list.delete(item) && !running.size && !workDirs.size) watch(false);
  };
}

/** Runs `work` in a new empty folder that only this user can open: a CLI reads project settings from its working folder. */
export async function withWorkDir<T>(work: (cwd: string) => Promise<T>): Promise<T> {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "trackjob-ai-"));
  const release = track(workDirs, cwd);
  try {
    return await work(cwd);
  } finally {
    removeDir(cwd);
    release();
  }
}

/** An answer is a few KB. Far more than this is a CLI that went wrong. */
const MAX_OUTPUT = 20_000_000;

/** Runs one CLI to its end. Rejects when it cannot start, takes too long or never stops talking; the caller judges the exit code. */
export function runCli(o: {
  label: string;
  bin: string;
  args: string[];
  stdin?: string;
  cwd: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs: number;
  installHint: string;
  /** Characters accepted per stream. */
  maxOutput?: number;
  /** How long a CLI may take to end after it was asked to, before it is forced. */
  killAfterMs?: number;
}): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const bin = o.bin.replace(/^~(?=\/)/, os.homedir());
    const notStarted = (e: NodeJS.ErrnoException) =>
      e.code === "ENOENT"
        ? new AssistantError(`${o.label} CLI not found ("${o.bin}"). ${o.installHint}`, "missing")
        : ["EACCES", "ENOTDIR", "ENOEXEC", "ERR_INVALID_ARG_VALUE"].includes(e.code ?? "")
          ? new AssistantError(`${o.label} CLI not found: "${o.bin}" is not a program. ${o.installHint}`, "missing")
          : new AssistantError(`${o.label} CLI did not start: ${e.message}`);
    const child = (() => {
      try {
        return spawn(bin, o.args, { cwd: o.cwd, env: o.env ?? process.env, stdio: ["pipe", "pipe", "pipe"], detached: true });
      } catch (e) {
        // Some failures come at once instead of as an "error" event.
        reject(notStarted(e as NodeJS.ErrnoException));
        return null;
      }
    })();
    if (!child) return;
    const release = track(running, child);
    const maxOutput = o.maxOutput ?? MAX_OUTPUT;
    let stdout = "";
    let stderr = "";
    let failure: AssistantError | null = null;
    let force: NodeJS.Timeout | undefined;
    let drain: NodeJS.Timeout | undefined;

    const giveUp = (error: AssistantError) => {
      if (failure) return;
      failure = error;
      stop(child, "SIGTERM");
      force = setTimeout(() => stop(child, "SIGKILL"), o.killAfterMs ?? 5000);
    };
    const timer = setTimeout(() => giveUp(new AssistantError(`${o.label} CLI timed out after ${Math.round(o.timeoutMs / 1000)}s`, "timeout")), o.timeoutMs);
    const finish = (code: number | null) => {
      for (const t of [timer, force, drain]) clearTimeout(t);
      // Whatever ignored the polite stop goes now: its parent, which we waited for, is gone.
      if (failure) stop(child, "SIGKILL");
      child.stdout.destroy();
      child.stderr.destroy();
      release();
      if (failure) reject(failure);
      else resolve({ code, stdout, stderr });
    };
    const read = (add: (text: string) => number) => (text: string) => {
      if (!failure && add(text) > maxOutput) giveUp(new AssistantError(`${o.label} CLI sent more than ${Math.round(maxOutput / 1_000_000)} MB of output`));
    };
    child.stdout.setEncoding("utf8").on("data", read((d) => (stdout += d).length));
    child.stderr.setEncoding("utf8").on("data", read((d) => (stderr += d).length));
    child.on("error", (e) => {
      failure = notStarted(e);
      finish(null);
    });
    child.on("close", finish);
    // "close" waits for everybody who holds the output, also for a program that the CLI left behind.
    child.on("exit", (code) => (drain = setTimeout(() => finish(code), 1500)));
    // A CLI that is logged out can exit before it reads a long prompt; its own message is the useful one.
    child.stdin.on("error", () => {});
    child.stdin.end(o.stdin ?? "");
  });
}

/** The JSON object in a CLI's output: alone, in a code fence, or between other lines. Null when there is none. */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  const lastLine = text.slice(Math.max(0, text.lastIndexOf("\n{") + 1));
  const candidates = [text, text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1), lastLine, text.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1] ?? ""];
  for (const candidate of candidates) {
    try {
      const value: unknown = JSON.parse(candidate);
      if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
    } catch {}
  }
  return null;
}
