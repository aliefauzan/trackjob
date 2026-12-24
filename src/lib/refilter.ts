import { currentOwnerId } from "./auth";
import { notTakenBack, skipJob } from "./repo";
import { getConfig } from "./settings";
import { getDb } from "./db";
import { addedByHand, filterReason, notOpenReason } from "./filters";
import { noopReporter, type Reporter } from "./hunt/reporter";
import { fetchDetail, politeDelay, RateLimitedError } from "./scraper/linkedin";
import { isThreadsJobPost, threadsPostedAt } from "./scraper/sources";
import { openChrome } from "./scraper/chrome";
import { closedReason } from "./scraper/full-ads";

export type Progress = (msg: string) => void;

export interface RefilterOptions {
  days: number;
  sinceHours: number;
  dry: boolean;
  open: boolean;
  checkLinkedin: boolean;
  /** Re-check only jobs found by this hunt run (`jobs.hunt_run_id`). */
  runId?: number | null;
}

export interface RefilterResult {
  checked: number;
  tally: Record<string, number>;
  unchanged: number;
}

/** Opened in Chrome. The web search finds pages on many sites, and nothing else notices when those are taken down. */
const BROWSER_SOURCES = new Set(["glints", "jobstreet", "kalibrr", "agentreach", "web", "firecrawl"]);
/** Karirhub and others send a removed job to a "not found" page that answers 200. */
const NOT_FOUND_URL = /\/(?:404|not-?found)\b/i;
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

/** The posting's schema.org JobPosting dates, which Glints and others put in the page. */
export function jobPostingDates(html: string): { postedAt: string | null; validThrough: string | null } {
  const posted = /"datePosted"\s*:\s*"([^"]+)"/.exec(html)?.[1];
  const valid = /"validThrough"\s*:\s*"([^"]+)"/.exec(html)?.[1];
  const ok = (v?: string) => (v && !Number.isNaN(new Date(v).getTime()) ? v : null);
  return { postedAt: ok(posted) ? new Date(posted!).toISOString() : null, validThrough: ok(valid) ? valid!.slice(0, 10) : null };
}

type Row = { id: number; source: string; external_id: string; url: string; title: string; company: string; description_text: string | null; seniority: string | null; posted_at: string | null; scraped_at: string; search_query: string | null; starred: number };

/**
 * Re-check jobs still waiting for review (stage new / shortlisted) and move the old, closed or
 * filtered ones to Skipped. Must run inside `runAsOwner`. A `StopRequested` from the reporter
 * propagates; what was found before it stays saved (a full check opens hundreds of pages).
 */
export async function refilterJobs(opts: RefilterOptions, progress: Progress, reporter: Reporter = noopReporter): Promise<RefilterResult> {
  const { days, sinceHours, dry, open, checkLinkedin, runId } = opts;
  const node = reporter.node("refilter");
  node.state("running");
  let errors = 0;
  let rateLimited = false;
  const sql = getDb();
  const ownerId = await currentOwnerId();
  const cfg = await getConfig("search");
  const rows = await sql<Row[]>`
    select id, source, external_id, url, title, company, description_text, seniority, posted_at::text, scraped_at::text, search_query, starred
    from jobs where owner_id = ${ownerId} and stage in ('new', 'shortlisted') and ${notTakenBack()}
    ${sinceHours > 0 ? sql`and scraped_at > now() - make_interval(hours => ${sinceHours})` : sql``}
    ${runId != null ? sql`and hunt_run_id = ${runId}` : sql``}
    order by id`;
  const skip = new Map<number, string>();
  const tally: Record<string, number> = {};
  // Saved at once: a check that is stopped, or a closed terminal, must not lose an hour of work.
  // Only jobs still waiting for review: one you moved on (tailored, applied…) while this ran stays put.
  const mark = async (id: number, reason: string) => {
    if (skip.has(id)) return;
    skip.set(id, reason);
    if (!dry) await skipJob(id, reason, `Re-filter: ${reason}`);
    const key = reason.startsWith("posted") ? "too old" : reason.split(" (")[0];
    tally[key] = (tally[key] ?? 0) + 1;
  };

  // A job you starred or added yourself does not get too old, like at the start of a search (`expireStaleJobs`).
  // An ad without a date is at least as old as the day it was found.
  const tooOld = (r: Row) => !r.starred && !addedByHand(r) && Date.now() - new Date(r.posted_at ?? r.scraped_at).getTime() > days * 86_400_000;

  // 1. Dates for Threads posts, then age.
  for (const r of rows) {
    await reporter.checkStop();
    if (r.source === "threads" && !r.posted_at) {
      r.posted_at = threadsPostedAt(r.external_id);
      if (r.posted_at && !dry) await sql`update jobs set posted_at = ${r.posted_at} where id = ${r.id}`;
    }
    if (tooOld(r)) await mark(r.id, `posted over ${days} days ago`);
  }

  // 2. Current filters, and Threads posts that are not tech job ads.
  for (const r of rows) {
    await reporter.checkStop();
    if (addedByHand(r)) continue;
    const reason = notOpenReason(r) ?? filterReason(r, cfg) ?? (r.source === "threads" ? isThreadsJobPost(r) : null);
    if (reason) await mark(r.id, reason);
  }

  // 3. Closed postings.
  if (open) {
    const linkedin = checkLinkedin ? rows.filter((r) => r.source === "linkedin" && !skip.has(r.id)) : [];
    progress(`Checking ${linkedin.length} LinkedIn postings…`);
    node.progress(`Checking ${linkedin.length} LinkedIn postings`);
    for (const [i, r] of linkedin.entries()) {
      await reporter.checkStop();
      // One graph event per posting, so a long check does not look dead.
      node.progress(`Checking LinkedIn postings ${i + 1}/${linkedin.length}`);
      if (i && i % 25 === 0) progress(`  ${i} of ${linkedin.length} checked`);
      try {
        const d = await fetchDetail(r.external_id);
        if (!d) await mark(r.id, "posting removed");
        else if (d.closed) await mark(r.id, "no longer accepting applications");
      } catch (e) {
        if (e instanceof RateLimitedError) {
          rateLimited = true;
          progress("LinkedIn rate-limited: stopping the LinkedIn check here.");
          break;
        }
        errors++;
        node.error(`LinkedIn ${r.external_id}: ${e instanceof Error ? e.message : String(e)}`);
      }
      await politeDelay(1_200);
    }

    const others = rows.filter((r) => BROWSER_SOURCES.has(r.source) && !/linkedin\.com|threads\.(?:com|net)/i.test(r.url) && !skip.has(r.id));
    if (others.length) {
      progress(`Checking ${others.length} job pages in headless Chrome…`);
      node.progress(`Checking ${others.length} job pages`);
      const browser = await openChrome();
      try {
        // A desktop Chrome user agent: Glints' firewall answers 403 to the headless default.
        const page = await browser.newPage({ userAgent: UA, locale: "en-US" });
        for (const [i, r] of others.entries()) {
          await reporter.checkStop();
          node.progress(`Checking job pages ${i + 1}/${others.length}`);
          if (i && i % 25 === 0) progress(`  ${i} of ${others.length} checked`);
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
            const closed = NOT_FOUND_URL.test(page.url()) ? "posting removed" : closedReason(res?.status() ?? null, title, text);
            if (closed) await mark(r.id, closed);
            else if (validThrough && validThrough < new Date().toISOString().slice(0, 10)) await mark(r.id, "no longer accepting applications");
            else if (tooOld(r)) await mark(r.id, `posted over ${days} days ago`);
          } catch (e) {
            // A page that will not load is left as it is.
            errors++;
            node.error(`${r.source} ${r.external_id}: ${e instanceof Error ? e.message.slice(0, 120) : String(e)}`);
          }
        }
      } finally {
        await browser.close();
      }
    }
  }

  await reporter.checkStop();
  progress(`${dry ? "Would skip" : "Skipped"} ${skip.size} of ${rows.length}: ${JSON.stringify(tally)}`);

  const result: RefilterResult = { checked: rows.length, tally, unchanged: rows.length - skip.size };
  node.count("seen", result.checked);
  for (const [reason, n] of Object.entries(tally)) node.count("filtered", n, reason);
  const warn = errors > 0 || rateLimited;
  node.state(warn ? "warn" : "done", rateLimited ? "LinkedIn rate-limited" : errors ? `${errors} postings could not be checked` : undefined, { ...result });
  return result;
}
