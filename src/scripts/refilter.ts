/**
 * Re-check jobs already in the database that are still waiting for you
 * (Not reviewed and Best matches), and move to Skipped the ones that are:
 *   - posted more than N days ago (default 30),
 *   - closed: LinkedIn "No longer accepting applications", Glints "This job was closed",
 *     JobStreet "This job is no longer advertised", or the posting is gone,
 *   - caught by the current filters in Settings (title words, seniority, years asked…),
 *   - Threads posts that are not tech job ads in Indonesian or English.
 * Threads posts without a date get one from their post ID first.
 * Jobs you tailored, applied to or are interviewing for are never touched.
 *
 * Usage:
 *   pnpm refilter                    every check
 *   pnpm refilter --days 14          age limit in days
 *   pnpm refilter --no-open          skip opening postings (age and filters only)
 *   pnpm refilter --no-linkedin      open Glints/JobStreet/Kalibrr postings, not LinkedIn
 *   pnpm refilter --since-hours 6    only jobs found in the last N hours
 *   pnpm refilter --dry              report without changing anything
 */
import nextEnv from "@next/env";
import { closeDb, getDb } from "../lib/db";
import { runAsOwner } from "../lib/auth";
import { refilterJobs } from "../lib/refilter";

nextEnv.loadEnvConfig(process.cwd());

function argValue(flag: string) {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const days = Number(argValue("--days") ?? 30);
  const dry = process.argv.includes("--dry");
  const open = !process.argv.includes("--no-open");
  const checkLinkedin = !process.argv.includes("--no-linkedin");
  const sinceHours = Number(argValue("--since-hours") ?? 0);
  const sql = getDb();
  const [owner] = await sql<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Sign in once first.");

  await runAsOwner(owner.id, () => refilterJobs({ days, sinceHours, dry, open, checkLinkedin }, (m) => console.log(m)));
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
