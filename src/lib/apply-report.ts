import { z } from "zod";
import { ASSISTANT_LABEL } from "./apply-rules";
import { webUrl } from "./chrome-tab";
import { APPLY_STATUSES, APPLY_STEPS, type ApplyRun, type ApplyStatus, type ApplyStep } from "./types";
import type { ApplyReport } from "./apply-runs";

/** Reads what the assistant reports with `pnpm tj apply` and refuses what must not be stored. */

const ASSISTANTS = Object.keys(ASSISTANT_LABEL) as ApplyRun["assistant"][];

const text = z.union([z.string(), z.number(), z.boolean()]).transform((v) => String(v).trim());
const question = text.pipe(z.string().min(1).max(500));
const answersSchema = z.array(z.object({ question, answer: text.pipe(z.string().max(10_000)) })).max(300);
const blanksSchema = z.array(z.object({ question, reason: text.pipe(z.string().min(1).max(500)) })).max(300);

const SECRET = /password|passcode|kata sandi|\botp\b|verification code|security code|kode verifikasi/i;

/** Throws without repeating the value: the message ends up in the assistant's transcript. */
export function readAnswers(json: unknown): ApplyRun["answers"] {
  const parsed = answersSchema.safeParse(json);
  if (!parsed.success) throw new Error(`--answers must be a JSON list of {"question": "...", "answer": "..."}: ${z.prettifyError(parsed.error)}`);
  const secret = parsed.data.find((a) => SECRET.test(a.question));
  if (secret) throw new Error(`Refused: "${secret.question.slice(0, 80)}" looks like a password or a one-time code. TrackJob never stores those, and only the user types them.`);
  return parsed.data;
}

export function readBlanks(json: unknown): ApplyRun["blanks"] {
  const parsed = blanksSchema.safeParse(json);
  if (!parsed.success) throw new Error(`--blanks must be a JSON list of {"question": "...", "reason": "..."}: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
}

/**
 * Options of `tj apply` as a report. `open` is the job's open run: a later report may leave
 * --assistant out. `readJson` reads a file, so tests need none.
 */
export function readReport(opt: Record<string, string>, open: Pick<ApplyRun, "assistant"> | undefined, readJson: (file: string) => unknown): ApplyReport {
  const pick = <T extends string>(name: string, allowed: readonly T[]): T | undefined => {
    const v = opt[name];
    if (v !== undefined && !(allowed as readonly string[]).includes(v)) throw new Error(`--${name} must be one of: ${allowed.join(", ")}`);
    return v as T | undefined;
  };
  if (opt.status === "sent") throw new Error("Only the user sends. After the user says it is sent: pnpm tj stage <id> applied --cv <url|tabId> --cv-label <name> --salary <text>");
  const assistant = pick("assistant", ASSISTANTS) ?? open?.assistant;
  if (!assistant) throw new Error(`--assistant is required to start: ${ASSISTANTS.join(", ")}`);
  const status = pick<ApplyStatus>("status", APPLY_STATUSES.filter((s) => s !== "sent"));
  const needs = opt.needs?.trim() || undefined;
  if (status === "needs_you" && !needs) throw new Error('--status needs_you needs --needs "<what the user has to do, in one sentence>"');
  if (needs && status !== "needs_you" && status !== "failed") throw new Error("--needs goes with --status needs_you (or failed, for the reason)");
  if (opt["form-url"] !== undefined && !webUrl(opt["form-url"])) throw new Error("--form-url must be an http(s) address");
  return {
    assistant,
    step: pick<ApplyStep>("step", APPLY_STEPS) ?? (status === "ready" ? "send" : undefined),
    status,
    needs: needs?.slice(0, 300),
    form_url: opt["form-url"],
    answers: opt.answers === undefined ? undefined : readAnswers(readJson(opt.answers)),
    blanks: opt.blanks === undefined ? undefined : readBlanks(readJson(opt.blanks)),
  };
}
