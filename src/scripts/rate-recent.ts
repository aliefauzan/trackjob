/**
 * Rate unrated new jobs scraped in the last N hours with the AI assistant.
 *   pnpm tsx src/scripts/rate-recent.ts 3
 */
import nextEnv from "@next/env";
import { closeDb, getDb } from "../lib/db";

nextEnv.loadEnvConfig(process.cwd());

async function main() {
  const hours = Number(process.argv[2] || 3);
  const db = getDb();
  const [owner] = await db<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  const ids = (await db<{ id: number }[]>`
    select id from jobs where owner_id = ${owner.id} and scraped_at >= now() - make_interval(hours => ${hours})
    and stage = 'new' and filter_reason is null and score is null order by id`).map((r) => r.id);
  console.log(`Rating ${ids.length} jobs`);
  const { runAsOwner } = await import("../lib/auth");
  const { scoreJobs } = await import("../lib/pipeline");
  let last = 0;
  const res = await runAsOwner(owner.id, () =>
    scoreJobs((msg) => {
      if (Date.now() - last < 15000) return;
      last = Date.now();
      console.log(new Date().toTimeString().slice(0, 8), msg);
    }, ids),
  );
  console.log(`Rated ${res.scored}, failed ${res.failed}.`);
  await closeDb();
}
main().catch((e) => { console.error(e); process.exit(1); });
