/**
 * Repair places and dates stored before the scrapers were fixed, from the public pages (no login, no AI):
 *   - Ashby jobs marked Remote that are hybrid or at the office (career board API, one request per company),
 *   - JobStreet jobs without their "(Remote)" or "(Hybrid)" (job page in headless Chrome),
 *   - Glints jobs without a posting date (same).
 * Only jobs in new, shortlisted and ready, and only the columns location and posted_at: never a stage, a
 * note or a rating. A job that changed since it was read stays as it is. Safe to stop and to run again.
 *
 * Usage: pnpm repair:places [--dry] [--limit 50]
 */
import nextEnv from "@next/env";
import { readFlags, wholeNumber } from "../lib/cli-flags";
import { closeDb, getDb } from "../lib/db";
import { withoutControls } from "../lib/repo";
import { atsBoard } from "../lib/scraper/boards";
import { openChrome } from "../lib/scraper/chrome";
import { pageFacts, readGlintsDetail, readJobStreetDetail } from "../lib/scraper/full-ads";
import { UA } from "../lib/scraper/sources";

nextEnv.loadEnvConfig(process.cwd());

type Row = { id: number; source: string; external_id: string; url: string; title: string; location: string | null; posted_at: string | null };

async function main() {
  const flags = readFlags(process.argv.slice(2), { values: ["--limit"], switches: ["--dry"] });
  const dry = !!flags["--dry"];
  const limit = wholeNumber(flags, "--limit", 10_000);
  const db = getDb();
  const tally = { ashby: 0, jobstreet: 0, glints: 0, unchanged: 0, unread: 0 };
  const [owner] = await db<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Sign in once first.");
  const open = db`owner_id = ${owner.id} and stage in ('new', 'shortlisted', 'ready')`;

  const save = async (r: Row, found: { location?: string; posted_at?: string }) => {
    const patch = withoutControls(found);
    if (!patch.location && !patch.posted_at) return void tally.unchanged++;
    tally[r.source as "ashby" | "jobstreet" | "glints"]++;
    console.log(`#${r.id} ${r.title.slice(0, 60)}: ${patch.location ? `${r.location ?? "no place"} -> ${patch.location}` : ""}${patch.posted_at ? ` posted ${patch.posted_at.slice(0, 10)}` : ""}`);
    if (dry) return;
    if (patch.location) await db`update jobs set location = ${patch.location} where id = ${r.id} and location is not distinct from ${r.location}`;
    if (patch.posted_at) await db`update jobs set posted_at = ${patch.posted_at} where id = ${r.id} and posted_at is null`;
  };

  const ashby = await db<Row[]>`
    select id, source, external_id, url, title, location, posted_at from jobs
    where ${open} and source = 'ashby' and external_id like '%:%' and location ~ '· Remote$' order by id desc limit ${limit}`;
  for (const slug of new Set(ashby.map((r) => r.external_id.split(":")[0]))) {
    try {
      const now = new Map((await atsBoard({ ats: "ashby", slug, name: "" })).map((j) => [j.external_id, j.location]));
      for (const r of ashby.filter((x) => x.external_id.startsWith(`${slug}:`))) {
        const location = now.get(r.external_id);
        await save(r, location && location !== r.location ? { location } : {});
      }
    } catch (e) {
      console.log(`Ashby ${slug}: ${(e as Error).message}`);
    }
  }

  const pages = await db<Row[]>`
    select id, source, external_id, url, title, location, posted_at from jobs
    where ${open} and (source = 'jobstreet' and external_id ~ '^\\d+$' and coalesce(location, '') !~* 'remote|hybrid|hibrid|jarak jauh'
      or source = 'glints' and posted_at is null)
    order by id desc limit ${limit}`;
  console.log(`${pages.length} job pages to read (about ${Math.ceil((pages.length * 3) / 60)} min).`);
  if (!pages.length) return tally;
  const browser = await openChrome();
  let failed = 0;
  try {
    const page = await browser.newPage({ userAgent: UA, locale: "id-ID" });
    for (const r of pages) {
      try {
        const d = r.source === "glints" ? (await readGlintsDetail(page, r.url)).detail : (await readJobStreetDetail(page, r.external_id)).detail;
        failed = 0;
        if (d) await save(r, pageFacts(r, "posted" in d ? { posted: d.posted } : "location" in d ? { location: d.location } : {}));
        else tally.unread++;
      } catch (e) {
        tally.unread++;
        console.log(`#${r.id}: ${(e as Error).message.split("\n")[0].slice(0, 120)}`);
        if (++failed >= 5) throw new Error("Five pages in a row did not open: stopped. Run it again later.");
      }
      await new Promise((done) => setTimeout(done, 800));
    }
  } finally {
    await browser.close();
  }
  return tally;
}

main()
  .then((tally) => console.log(`${process.argv.includes("--dry") ? "Would repair" : "Repaired"}: ${JSON.stringify(tally)}`))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
