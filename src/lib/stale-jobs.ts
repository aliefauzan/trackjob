import { currentOwnerId } from "./auth";
import { getDb } from "./db";
import { notTakenBack } from "./repo";

/** Jobs you never looked at, posted longer ago than this, are the ones worth clearing out in one go. */
export const STALE_DAYS = 14;

/** Same rule as `pnpm tj skip-stale`: still new, not filtered, not starred, not taken back from Skipped. */
const stale = (sql: ReturnType<typeof getDb>, ownerId: string, days: number) => sql`
  owner_id = ${ownerId} and stage = 'new' and filter_reason is null and starred = 0 and ${notTakenBack()}
  and coalesce(posted_at, scraped_at) < now() - (${days} * interval '1 day')`;

export async function countStaleJobs(days = STALE_DAYS): Promise<number> {
  const sql = getDb();
  const [row] = await sql<{ n: number }[]>`select count(*)::int n from jobs where ${stale(sql, await currentOwnerId(), days)}`;
  return row.n;
}

/** Moves them to Skipped, with the reason and a line in each job's history. One statement: all or nothing. */
export async function skipStaleJobs(days = STALE_DAYS): Promise<number> {
  const sql = getDb();
  const ownerId = await currentOwnerId();
  const reason = `not reviewed within ${days} days`;
  const rows = await sql`
    with moved as (
      update jobs set stage = 'skipped', stage_updated_at = now(), filter_reason = ${reason}
      where ${stale(sql, ownerId, days)} returning id
    )
    insert into events (owner_id, job_id, type, from_stage, to_stage, message)
    select ${ownerId}, id, 'stage', 'new', 'skipped', ${`Expired: ${reason}`} from moved returning id`;
  return rows.length;
}
