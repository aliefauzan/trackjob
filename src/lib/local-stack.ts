import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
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

/** Answers something on this port at one of these addresses? */
export async function answers(port: number, hosts: string[]): Promise<boolean> {
  const tries = hosts.map((host) => new Promise<boolean>((resolve) => {
    const socket = net.connect({ host, port, timeout: 1500 });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.on("connect", () => done(true)).on("timeout", () => done(false)).on("error", () => done(false));
  }));
  return (await Promise.all(tries)).includes(true);
}

/**
 * Docker publishes the ports of a container on every network of this computer, and the local Supabase has a password that
 * everybody knows: on a shared Wi-Fi the database would be open. Only Docker's own settings can change that.
 */
export async function databaseOpenToNetwork(databaseUrl = process.env.SUPABASE_DATABASE_URL ?? "", hosts?: string[]): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(databaseUrl);
  } catch {
    return false;
  }
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return false;
  const own = Object.values(os.networkInterfaces()).flatMap((list) => list ?? []).filter((a) => a.family === "IPv4" && !a.internal).map((a) => a.address);
  return answers(Number(url.port) || 5432, hosts ?? own);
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

/**
 * Bring a database from an earlier version up to date. `supabase start` applies migrations only when
 * it creates the database, so after a `git pull` the new tables would be missing. Data is kept.
 */
export function applyMigrations(): { ok: boolean; error: string } {
  const dir = localDir();
  // No local stack (for example a hosted Supabase project): nothing to do here.
  if (!has("supabase") || !fs.existsSync(path.join(dir, "supabase", "config.toml"))) return { ok: true, error: "" };
  const res = spawnSync("supabase", ["migration", "up", "--local"], { cwd: dir, encoding: "utf8", timeout: 120_000 });
  return { ok: res.status === 0, error: res.status === 0 ? "" : (res.stderr || res.error?.message || "").trim().slice(0, 500) };
}

/** Migration files that the database has not run yet. Empty when that cannot be read. */
export async function pendingMigrations(): Promise<string[]> {
  const { getDb } = await import("./db");
  const dir = path.join(process.cwd(), "supabase", "migrations");
  if (!fs.existsSync(dir)) return [];
  try {
    const rows = await getDb()<{ version: string }[]>`select version from supabase_migrations.schema_migrations`;
    const done = new Set(rows.map((r) => r.version));
    return fs.readdirSync(dir).filter((f) => /^\d+_.*\.sql$/.test(f) && !done.has(f.split("_")[0])).sort();
  } catch {
    return [];
  }
}

const urlFile = () => path.join(process.env.TRACKJOB_DATA_DIR || path.join(process.cwd(), "data"), "app-url");

/** Remember where `pnpm launch` started the app, so links printed by other commands are right. */
export function saveLocalAppUrl(url: string): void {
  fs.mkdirSync(path.dirname(urlFile()), { recursive: true });
  fs.writeFileSync(urlFile(), url);
}

/** Address of the app on this computer, for links in terminal output. */
export function localAppUrl(): string {
  const fixed = process.env.TRACKJOB_APP_URL_LOCAL?.trim();
  if (fixed) return fixed.replace(/\/$/, "");
  try {
    const saved = fs.readFileSync(urlFile(), "utf8").trim();
    if (/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(saved)) return saved;
  } catch {}
  return "http://127.0.0.1:3000";
}

export type PortOwner = "free" | "this-app" | "other";

/** Who listens on this port: nobody, the app started from `appDir`, or another program. */
export function portOwner(port: number, appDir = process.cwd()): PortOwner {
  const pids = spawnSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" }).stdout?.split("\n").filter(Boolean) ?? [];
  if (!pids.length) return "free";
  const dirs = pids.map((pid) => spawnSync("lsof", ["-a", "-p", pid, "-d", "cwd", "-Fn"], { encoding: "utf8" }).stdout ?? "");
  const real = fs.realpathSync(appDir);
  return dirs.some((d) => d.split("\n").includes(`n${real}`)) ? "this-app" : "other";
}

/**
 * The port to use: the wanted one, or the next one that is free or already runs this app.
 * Another project often sits on 3000.
 */
export function choosePort(wanted: number, owner: (port: number) => PortOwner = portOwner): { port: number; running: boolean } | null {
  for (let port = wanted; port < wanted + 20; port++) {
    const who = owner(port);
    if (who !== "other") return { port, running: who === "this-app" };
  }
  return null;
}

export async function appUp(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(4000) });
    return res.status < 500;
  } catch {
    return false;
  }
}
