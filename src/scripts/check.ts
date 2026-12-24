/**
 * `pnpm check`: is everything TrackJob needs in place? Each failed line says how to fix it.
 * Changes nothing, except the stored state of the AI assistant (it gets one small test call). Exit code 1 if a required part is missing.
 */
import fs from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";
import { runAsOwner } from "../lib/auth";
import { readFlags } from "../lib/cli-flags";
import { llmConfigSchema } from "../lib/config";
import { closeDb, getDb } from "../lib/db";
import { ASSISTANTS } from "../lib/llm/assistant-info";
import { claudeLosesLogin } from "../lib/llm/cli-version";
import { checkAssistant, probeAssistant, type AssistantStatus } from "../lib/llm/assistants";
import { appUp, databaseOpenToNetwork, dbUp, dockerUp, has, localAppUrl, localDir, pendingMigrations } from "../lib/local-stack";
import { readSessionStatus } from "../lib/session-status";
import { getConfig } from "../lib/settings";

nextEnv.loadEnvConfig(process.cwd());

let failed = 0;
function line(ok: boolean | "warn", what: string, fix = "") {
  if (ok === false) failed++;
  console.log(`${ok === true ? "✔" : ok === "warn" ? "!" : "✖"} ${what}${ok !== true && fix ? `\n    → ${fix}` : ""}`);
}

async function main() {
  readFlags(process.argv.slice(2), {});
  const node = Number(process.versions.node.split(".")[0]);
  line(node >= 22, `Node.js ${process.versions.node}`, "Install Node 22 or newer: brew install node@22");
  line(has("docker"), "Docker CLI", "brew install colima docker   (or install Docker Desktop / OrbStack)");
  const docker = dockerUp();
  line(docker, "Container runtime is running", "Open Docker Desktop, or run: colima start   (pnpm launch does this for you)");
  line(has("supabase"), "Supabase CLI", "brew install supabase/tap/supabase");

  const env = fs.existsSync(path.join(process.cwd(), ".env.local"));
  line(env, ".env.local", "Run ./setup.sh: it writes this file");
  const need = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_DATABASE_URL", "TRACKJOB_SECRET_KEY"];
  const missing = need.filter((k) => !process.env[k]?.trim());
  if (env) line(!missing.length, "Required settings in .env.local", `Missing: ${missing.join(", ")}. Run ./setup.sh again or copy them from .env.example`);

  const dir = localDir();
  line(fs.existsSync(path.join(dir, "supabase", "config.toml")), `Supabase folder ${dir}`, "Run ./setup.sh: it creates the folder and links the migrations");
  const db = docker && (await dbUp());
  line(db, "Database answers", `cd ${dir} && supabase start   (pnpm launch does this for you)`);
  if (db && (await databaseOpenToNetwork())) {
    line("warn", "Other computers on your network may be able to open the database", `Docker Desktop: set "Port binding behavior" in the network settings to localhost, then: cd ${dir} && supabase stop && supabase start   (your data stays). Or turn on "Block all incoming connections" in the macOS firewall`);
  }

  // Without a database there is no saved choice: check the default assistant.
  let llm = llmConfigSchema.parse({});
  const usesAssistant = () => llm.lightweightProvider === "assistant" || llm.writingProvider === "assistant";
  let ai: AssistantStatus | null = null;
  if (db) {
    const sql = getDb();
    const [tables] = await sql<{ n: number }[]>`select count(*)::int as n from information_schema.tables where table_schema = 'public' and table_name in ('jobs','settings','answers','tasks')`;
    line(tables.n === 4, "Database tables", `Add them: cd ${dir} && supabase migration up --local`);
    const pending = await pendingMigrations();
    if (tables.n === 4) line(!pending.length, "Database is up to date", `${pending.length} update(s) missing. Run: pnpm launch   (your data stays)`);
    const [owner] = await sql<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
    line(!!owner, "Local account", "Run ./setup.sh: it creates the account");
    if (owner && tables.n === 4) {
      await runAsOwner(owner.id, async () => {
        llm = await getConfig("llm");
        if (usesAssistant()) ai = await checkAssistant(llm.assistant);
        const { setupSteps } = await import("../lib/onboarding");
        for (const s of await setupSteps()) line(s.done ? true : s.forSearch ? false : "warn", `Setup: ${s.label}`, `Open the app → ${s.href}`);
      });
    }
  }

  if (usesAssistant()) {
    const { label, loginCommand, installHint } = ASSISTANTS[llm.assistant];
    const { state, detail } = ai ?? (await probeAssistant(llm.assistant, llm));
    const fix = { connected: "", login: `Run: ${loginCommand}`, missing: `Install it: ${installHint}   (or pick another assistant or an API key in Pengaturan → Asisten AI)`, error: detail }[state];
    line(state === "connected", `AI assistant answers: ${label}`, fix);
    const old = llm.assistant === "claude" ? claudeLosesLogin(llm.cliPath) : null;
    if (old) line("warn", `Claude Code ${old} can lose its login on macOS`, "Update it, then log in once more: claude update   (with Homebrew: brew upgrade --cask claude-code)");
  }
  line(fs.existsSync("/Applications/Google Chrome.app") ? true : "warn", "Google Chrome (Glints and JobStreet scraping)", "brew install --cask google-chrome");

  const session = readSessionStatus();
  for (const site of ["threads", "linkedin"] as const) {
    line(session[site]?.signedInAt ? true : "warn", `Scraper login: ${site}`, `Only needed when ${site} blocks the free search: pnpm signin ${site}`);
  }
  const url = localAppUrl();
  line((await appUp(url)) ? true : "warn", `App is running at ${url}`, "Start it: pnpm launch");

  console.log(failed ? `\n${failed} required item(s) need attention.` : "\nAll required parts are in place.");
  if (failed) process.exitCode = 1;
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
