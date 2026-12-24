import { spawnSync } from "node:child_process";

/**
 * Claude Code before 2.1.329 can sign itself out again and again on macOS, when it can read the
 * Keychain but not save the renewed login to it (its changelog, 2.1.329). TrackJob then stops rating.
 */
export const CLAUDE_KEEPS_LOGIN = "2.1.329";

/** "2.1.296 (Claude Code)" is older than "2.1.329". False when either text holds no version. */
export function olderThan(version: string, wanted: string): boolean {
  const read = (s: string) => s.match(/(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
  const [have, need] = [read(version), read(wanted)];
  if (!have || !need) return false;
  for (let i = 0; i < 3; i++) if (have[i] !== need[i]) return have[i] < need[i];
  return false;
}

/** The version of an old Claude Code that loses its login on macOS, or null when it is fine or absent. */
export function claudeLosesLogin(bin = "claude"): string | null {
  if (process.platform !== "darwin") return null;
  const out = spawnSync(bin, ["--version"], { encoding: "utf8", timeout: 10_000 }).stdout ?? "";
  return olderThan(out, CLAUDE_KEEPS_LOGIN) ? out.match(/\d+\.\d+\.\d+/)![0] : null;
}
