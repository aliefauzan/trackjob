/**
 * Start TrackJob for the day with one command: `pnpm launch`.
 *
 *   1. Starts the container runtime (Docker Desktop, OrbStack or Colima) if it is off.
 *   2. Starts the local Supabase database if it does not answer.
 *   3. Starts the web app and the worker (`pnpm dev`), unless they already run.
 *   4. Opens the app in your browser.
 *
 *   pnpm launch --no-open     do not open the browser
 *
 * Stop it with Ctrl+C. The database keeps running in the background.
 */
import { spawn, spawnSync } from "node:child_process";
import nextEnv from "@next/env";
import { appUp, ensureDatabase, ensureDocker } from "../lib/local-stack";

nextEnv.loadEnvConfig(process.cwd());

const url = (process.env.TRACKJOB_APP_URL_LOCAL || process.env.TRACKJOB_APP_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const open = !process.argv.includes("--no-open");
const log = (m: string) => console.log(`[launch] ${m}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  if (!process.env.SUPABASE_DATABASE_URL) throw new Error("No .env.local yet. Run ./setup.sh first (see docs/QUICKSTART.id.md).");
  if (!(await ensureDocker(log))) throw new Error("The container runtime did not start. Open Docker Desktop (or run `colima start`), then run `pnpm launch` again. `pnpm check` shows what is missing.");
  if (!(await ensureDatabase(log))) throw new Error("The database did not come up. Run `pnpm check` to see why.");
  if (await appUp(url)) {
    log(`TrackJob is already running at ${url}`);
    if (open) spawnSync("open", [url]);
    return;
  }
  log("Starting the web app and the worker…");
  const dev = spawn("pnpm", ["dev"], { stdio: "inherit", env: process.env });
  const stop = () => dev.kill("SIGINT");
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  void (async () => {
    for (let i = 0; i < 60; i++) {
      await sleep(2000);
      if (await appUp(url)) {
        log(`Ready: ${url}`);
        if (open) spawnSync("open", [url]);
        return;
      }
    }
    log(`The app did not answer at ${url} after 2 minutes. Check the output above.`);
  })();
  await new Promise<void>((resolve) => dev.on("exit", (code) => {
    process.exitCode = code ?? 0;
    resolve();
  }));
}

main().catch((e) => {
  console.error(`[launch] ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
});
