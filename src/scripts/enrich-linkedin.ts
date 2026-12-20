/**
 * Fill in LinkedIn jobs that were added by hand or by a seed file (no detail
 * page fetched yet): description, posting date, applicants, apply type.
 * Postings LinkedIn marks "No longer accepting applications" move to Skipped.
 *
 * Usage: pnpm enrich:linkedin [--all]
 *   default: only jobs with no description or no posting date
 *   --all:   re-check every open LinkedIn job (new / shortlisted / ready)
 *
 * Uses LinkedIn's public guest pages (no login), one request every ~3 s.
 * Safe to stop and re-run.
 */
import nextEnv from "@next/env";
import { runAsOwner } from "../lib/auth";
import { closeDb, getDb } from "../lib/db";
import { enrichLinkedin } from "../lib/enrich";

nextEnv.loadEnvConfig(process.cwd());

const all = process.argv.includes("--all");

async function main() {
  const sql = getDb();
  const [owner] = await sql<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Sign in once first.");

  await runAsOwner(owner.id, () => enrichLinkedin({ all }, (m) => console.log(m)));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
