import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * The local stack TrackJob runs on: a container runtime (Docker Desktop, OrbStack
 * or Colima) and the Supabase containers started from a folder outside the repo.
 * Used by `pnpm launch` and `pnpm check`.
 */

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function has(cmd: string): boolean {
  return spawnSync("/bin/sh", ["-c", `command -v ${cmd}`], { stdio: "ignore" }).status === 0;
}

export function dockerUp(): boolean {
  try {
    execFileSync("docker", ["info"], { stdio: "ignore", timeout: 15_000 });
    return true;
  } catch {
    return false;
  }
}

/** Where `supabase start` is run. setup.sh writes TRACKJOB_LOCAL_DIR to .env.local. */
export function localDir(): string {
  return process.env.TRACKJOB_LOCAL_DIR?.trim() || path.join(os.homedir(), "trackjob-local");
}

/** Start whichever container runtime is installed and wait for it. Returns false if none is installed or it did not come up. */
export async function ensureDocker(log: (m: string) => void, timeoutMs = 180_000): Promise<boolean> {
  if (dockerUp()) return true;
  if (!has("docker")) return false;
  if (has("colima")) {
    log("Starting Colima…");
    spawnSync("colima", ["start"], { stdio: "inherit" });
  } else if (fs.existsSync("/Applications/OrbStack.app")) {
    log("Opening OrbStack…");
    spawnSync("open", ["-a", "OrbStack"]);
  } else if (fs.existsSync("/Applications/Docker.app")) {
    log("Opening Docker Desktop…");
    spawnSync("open", ["-a", "Docker"]);
  } else return false;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (dockerUp()) return true;
    await sleep(3000);
  }
  return false;
}

export async function dbUp(): Promise<boolean> {
  const url = process.env.SUPABASE_DATABASE_URL?.trim();
  if (!url) return false;
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} });
  try {
    await sql`select 1`;
    return true;
  } catch {
    return false;
  } finally {
    await sql.end({ timeout: 2 }).catch(() => {});
  }
}

/** Start the Supabase containers if the database does not answer. */
export async function ensureDatabase(log: (m: string) => void): Promise<boolean> {
  if (await dbUp()) return true;
  const dir = localDir();
  if (has("supabase") && fs.existsSync(path.join(dir, "supabase", "config.toml"))) {
    log(`Starting Supabase in ${dir} (the first start downloads images and can take 10 minutes)…`);
    spawnSync("supabase", ["start"], { cwd: dir, stdio: "inherit" });
  }
  for (let i = 0; i < 30; i++) {
    if (await dbUp()) return true;
    if (i === 0) log("Waiting for the database…");
    await sleep(3000);
  }
  return false;
}

export async function appUp(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(4000) });
    return res.status < 500;
  } catch {
    return false;
  }
}
