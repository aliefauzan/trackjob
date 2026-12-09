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
import { getConfig } from "../lib/settings";
import { closeDb, getDb } from "../lib/db";
import { filterReason } from "../lib/filters";
import { fetchDetail, politeDelay, RateLimitedError } from "../lib/scraper/linkedin";
import { isThreadsJobPost, threadsPostedAt } from "../lib/scraper/sources";
import { runAsOwner } from "../lib/auth";
import { closedReason } from "../lib/scraper/full-ads";

nextEnv.loadEnvConfig(process.cwd());

const BROWSER_SOURCES = new Set(["glints", "jobstreet", "kalibrr"]);
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

/** The posting's schema.org JobPosting dates, which Glints and others put in the page. */
export function jobPostingDates(html: string): { postedAt: string | null; validThrough: string | null } {
  const posted = /"datePosted"\s*:\s*"([^"]+)"/.exec(html)?.[1];
  const valid = /"validThrough"\s*:\s*"([^"]+)"/.exec(html)?.[1];
  const ok = (v?: string) => (v && !Number.isNaN(new Date(v).getTime()) ? v : null);
  return { postedAt: ok(posted) ? new Date(posted!).toISOString() : null, validThrough: ok(valid) ? valid!.slice(0, 10) : null };
}

type Row = { id: number; source: string; external_id: string; url: string; title: string; company: string; description_text: string | null; seniority: string | null; posted_at: string | null };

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

  await runAsOwner(owner.id, async () => {
    const cfg = await getConfig("search");
    const rows = await sql<Row[]>`
      select id, source, external_id, url, title, company, description_text, seniority, posted_at::text
      from jobs where stage in ('new', 'shortlisted')
      ${sinceHours > 0 ? sql`and scraped_at > now() - make_interval(hours => ${sinceHours})` : sql``}
      order by id`;
    const skip = new Map<number, string>();
    const tally: Record<string, number> = {};
    const mark = (id: number, reason: string) => {
      if (skip.has(id)) return;
      skip.set(id, reason);
      const key = reason.startsWith("posted") ? "too old" : reason.split(" (")[0];
      tally[key] = (tally[key] ?? 0) + 1;
    };

    // 1. Dates for Threads posts, then age.
    for (const r of rows) {
      if (r.source === "threads" && !r.posted_at) {
        r.posted_at = threadsPostedAt(r.external_id);
        if (r.posted_at && !dry) await sql`update jobs set posted_at = ${r.posted_at} where id = ${r.id}`;
      }
      if (r.posted_at && Date.now() - new Date(r.posted_at).getTime() > days * 86_400_000) mark(r.id, `posted over ${days} days ago`);
    }

    // 2. Current filters, and Threads posts that are not tech job ads.
    for (const r of rows) {
      const reason = filterReason(r, cfg) ?? (r.source === "threads" ? isThreadsJobPost(r) : null);
      if (reason) mark(r.id, reason);
    }

    // 3. Closed postings.
    if (open) {
      const linkedin = checkLinkedin ? rows.filter((r) => r.source === "linkedin" && !skip.has(r.id)) : [];
      console.log(`Checking ${linkedin.length} LinkedIn postings…`);
      for (const r of linkedin) {
        try {
          const d = await fetchDetail(r.external_id);
          if (!d) mark(r.id, "posting removed");
          else if (d.closed) mark(r.id, "no longer accepting applications");
        } catch (e) {
          if (e instanceof RateLimitedError) {
            console.log("LinkedIn rate-limited: stopping the LinkedIn check here.");
            break;
          }
        }
        await politeDelay(1_200);
      }

      const others = rows.filter((r) => BROWSER_SOURCES.has(r.source) && !skip.has(r.id));
      if (others.length) {
        console.log(`Checking ${others.length} Glints/JobStreet/Kalibrr postings in headless Chrome…`);
        const { chromium } = await import("playwright");
        const browser = await chromium.launch({ headless: true, channel: "chrome" }).catch(() => chromium.launch({ headless: true }));
        try {
          // A desktop Chrome user agent: Glints' firewall answers 403 to the headless default.
          const page = await browser.newPage({ userAgent: UA, locale: "en-US" });
          for (const r of others) {
            try {
              const res = await page.goto(r.url, { waitUntil: "domcontentloaded", timeout: 45_000 });
              await page.waitForTimeout(2_500);
              if (res?.status() === 403) continue;
              const [text, html, title] = await Promise.all([page.evaluate(() => document.body.innerText), page.content(), page.title()]);
              const { postedAt, validThrough } = jobPostingDates(html);
              if (postedAt && !r.posted_at) {
                r.posted_at = postedAt;
                if (!dry) await sql`update jobs set posted_at = ${postedAt} where id = ${r.id}`;
              }
              const closed = closedReason(res?.status() ?? null, title, text);
              if (closed) mark(r.id, closed);
              else if (validThrough && validThrough < new Date().toISOString().slice(0, 10)) mark(r.id, "no longer accepting applications");
              else if (r.posted_at && Date.now() - new Date(r.posted_at).getTime() > days * 86_400_000) mark(r.id, `posted over ${days} days ago`);
            } catch {
              // A page that will not load is left as it is.
            }
          }
        } finally {
          await browser.close();
        }
      }
    }

    if (!dry) {
      // Only jobs still waiting for review: one you moved on (tailored, applied…) while this ran stays put.
      for (const [id, reason] of skip) await sql`update jobs set stage = 'skipped', filter_reason = ${reason}, stage_updated_at = now() where id = ${id} and stage in ('new', 'shortlisted')`;
    }
    console.log(`${dry ? "Would skip" : "Skipped"} ${skip.size} of ${rows.length}: ${JSON.stringify(tally)}`);
  });
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
