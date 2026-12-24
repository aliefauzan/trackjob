import fs from "node:fs";
import path from "node:path";
import { extractLinks, extractText, getDocumentProxy } from "unpdf";
import { BOARD_LABEL, EXTRA_SOURCE_LABEL, type SearchConfig } from "./config";
import { ageDays, expireStaleJobs, filterReason, looksRemote, onsiteIsFine } from "./filters";
import { checkCv2, cv2Schema, isCv2, readCv2Report, renderCv2Html, type CheckResult, type Cv2Report } from "./cv/cv2";
import { cvFileName, htmlToPdf, pdfPageCount } from "./cv/pdf";
import { declaredSkills, loadPortfolio, portfolioEvidence, type PortfolioAssets } from "./cv/portfolio";
import { cvLanguage, renderCoverLetterHtml, renderCvHtml } from "./cv/render";
import { buildPrepPack, cvToText, parseCv, reviseCv2, scoreJob, tailorCv2, tailorForJob, writeMessage, writeOutreach, type MessageKind } from "./llm/prompts";
import { asRelation, CONNECT_NOTE_MAX, nextStep, readThread, type OutreachStep, type StoredSuggestions } from "./outreach";
import * as repo from "./repo";
import { fetchDetail, politeDelay, RateLimitedError, searchPage } from "./scraper/linkedin";
import { fetchRemoteBoards, matchesKeywords, openToRegion, withinWindow } from "./scraper/remote";
import { fetchExtraSources } from "./scraper/sources";
import { ingestSourceJobs, tallyReason } from "./hunt/ingest";
import { noopReporter, StopRequested, type NodeReporter, type Reporter } from "./hunt/reporter";
import type { NodeId } from "./hunt/types";
import { AssistantError, blocksEveryCall } from "./llm/cli";
import { getConfig, getProfile, setProfile, safeJson } from "./settings";
import { cvSchema, type Cv, type JobRow } from "./types";
import { enrichFullAds, type FullAdJob } from "./scraper/full-ads";

type Progress = (msg: string) => void;

// ---------------------------------------------------------------------------
// Scrape
// ---------------------------------------------------------------------------

export interface ScrapeOverrides {
  /** Search LinkedIn only: skip remote boards and extra sources. */
  linkedinOnly?: boolean;
  /** Skip LinkedIn: remote boards and extra sources only. */
  skipLinkedin?: boolean;
  /** Replace saved search settings for this run only (e.g. postedWithin, queries). */
  search?: Partial<SearchConfig>;
}

export const emptyScrapeStats = (): ScrapeStats => ({ seen: 0, inserted: 0, filtered: 0, duplicates: 0, errors: 0, known: 0, dropped: 0, reasons: {} });

/**
 * Scrapes every enabled source. `stats` is filled as it goes and returned; pass your own to read
 * what was saved when a stop (`StopRequested`) ends the scrape early.
 */
export async function scrape(progress: Progress, overrides: ScrapeOverrides = {}, reporter: Reporter = noopReporter, stats: ScrapeStats = emptyScrapeStats()): Promise<ScrapeStats> {
  const [saved, automation] = await Promise.all([getConfig("search"), getConfig("automation")]);
  const cfg: SearchConfig = { ...saved, ...overrides.search };
  const { requestDelayMs } = automation;
  const queries = overrides.skipLinkedin ? [] : cfg.queries.filter((q) => q.enabled);
  const xs = cfg.extraSources;
  const others = !overrides.linkedinOnly;
  const anyExtra = xs.kalibrr || xs.jobstreet || xs.glintsBrowser || xs.firecrawl.glints || xs.firecrawl.threads || xs.firecrawl.webQueries.length > 0 || xs.agentReach.enabled || xs.gigs || (xs.ats.enabled && xs.ats.companies.length > 0) || Object.values(xs.boards).some(Boolean);
  if (!queries.length && !(others && (cfg.remoteBoards.enabled || anyExtra)) && !overrides.skipLinkedin) throw new Error("No enabled search queries. Add one in Settings.");

  let current = 0;
  const guest = reporter.node("linkedin_guest");
  const guestExtra = { requests: 0, rateLimitedAt: null as string | null };
  let guestErrors = 0;
  let guestPages = 0;
  const guestError = (msg: string) => {
    stats.errors++;
    guestErrors++;
    guest.error(msg);
  };
  if (queries.length) guest.state("running", undefined, guestExtra);
  try {
  for (const [qi, q] of queries.entries()) {
    current = qi;
    const label = `"${q.keywords}" in ${q.location}${q.remoteOnly ? " (remote)" : ""}`;
    for (let page = 0; page < cfg.maxPagesPerQuery; page++) {
      await reporter.checkStop();
      progress(`${label} — page ${page + 1}/${cfg.maxPagesPerQuery}`);
      guest.progress(`${label} — page ${page + 1}/${cfg.maxPagesPerQuery}`);
      let cards;
      try {
        guestExtra.requests++;
        cards = await searchPage(q.keywords, q.location, cfg, page, q.remoteOnly);
      } catch (e) {
        if (e instanceof RateLimitedError) {
          guestExtra.rateLimitedAt = label;
          throw e;
        }
        guestError(`${label} page ${page + 1}: ${(e as Error).message.slice(0, 200)}`);
        break;
      }
      guestPages++;
      if (!cards.length) break;

      for (const card of cards) {
        stats.seen++;
        guest.count("seen");
        if (await repo.jobExists("linkedin", card.externalId)) {
          stats.known++;
          guest.count("known");
          continue;
        }
        if (await repo.findDuplicate(card.company, card.title, card.postedAt)) {
          stats.duplicates++;
          guest.count("duplicates");
          continue;
        }
        // Already past the age limit (LinkedIn's "past week" is approximate): not worth a request.
        if (cfg.maxJobAgeDays && card.postedAt && ageDays({ posted_at: card.postedAt, scraped_at: "" }) > cfg.maxJobAgeDays + 1) {
          stats.filtered++;
          tallyReason(stats, "too old");
          guest.count("filtered", 1, "too old");
          continue;
        }
        // Cheap title/company filter before spending a request on the detail page.
        const early = filterReason({ title: card.title, company: card.company }, { ...cfg, requireAnyKeywords: [], excludeDescriptionKeywords: [] });
        let detail = null;
        if (!early) {
          await politeDelay(requestDelayMs);
          try {
            guestExtra.requests++;
            detail = await fetchDetail(card.externalId);
          } catch (e) {
            if (e instanceof RateLimitedError) {
              guestExtra.rateLimitedAt = label;
              throw e;
            }
            guestError(`${card.title} — ${card.company}: ${(e as Error).message.slice(0, 200)}`);
          }
        }
        const job = {
          source: "linkedin",
          external_id: card.externalId,
          url: card.url,
          apply_type: detail?.applyType ?? "unknown",
          title: detail?.title || card.title,
          company: detail?.company || card.company,
          company_url: detail?.companyUrl ?? card.companyUrl,
          company_logo: card.companyLogo,
          location: detail?.location ?? card.location,
          employment_type: detail?.employmentType ?? null,
          seniority: detail?.seniority ?? null,
          industries: detail?.industries ?? null,
          job_function: detail?.jobFunction ?? null,
          description_html: detail?.descriptionHtml ?? null,
          description_text: detail?.descriptionText ?? null,
          posted_at: card.postedAt ?? detail?.postedAt ?? null,
          applicants: detail?.applicants ?? null,
          salary: card.salary ?? detail?.salary ?? null,
          search_query: `${q.keywords} @ ${q.location}${q.remoteOnly ? " (remote)" : ""}${cfg.postedWithinHours ? ` · past ${cfg.postedWithinHours}h` : ""}`,
        };
        const reason = early ?? (detail?.closed ? "no longer accepting applications" : null) ?? filterReason(job, cfg) ?? (q.remoteOnly && detail && !looksRemote(job) && !onsiteIsFine(job.location, cfg.queries) ? "not remote (LinkedIn ignored the remote filter)" : null);
        const id = await repo.insertJob({ ...job, filter_reason: reason, hunt_run_id: reporter.runId, source_node: "linkedin_guest" });
        countInsert(stats, guest, id, reason);
      }
      await politeDelay(requestDelayMs);
    }
  }
  if (queries.length) guest.state(!guestErrors ? "done" : guestPages ? "warn" : "failed", undefined, guestExtra);
  } catch (e) {
    if (e instanceof RateLimitedError) guest.state("rate_limited", `HTTP 429 at ${guestExtra.rateLimitedAt}`, guestExtra);
    // LinkedIn's guest pages are rate limited: finish the remaining queries signed in as you, then go on with the other sources.
    if (!(e instanceof RateLimitedError) || !xs.sessionFallback.linkedin) throw e;
    progress(`LinkedIn rate limit (HTTP 429). Searching the remaining ${queries.length - current} queries with your LinkedIn login…`);
    await scrapeLinkedinSession(queries.slice(current), cfg, stats, progress, reporter);
  }
  if (!others) return stats;
  if (cfg.remoteBoards.enabled) await scrapeRemoteBoards(cfg, stats, progress, reporter);
  await scrapeExtraSources(cfg, stats, progress, reporter);
  return stats;
}

/** Every source, also when LinkedIn stops answering and your login may not take over: the other sites still run. `pnpm hunt` does this itself. */
export async function scrapeAll(progress: Progress, reporter: Reporter = noopReporter): Promise<ScrapeStats> {
  const stats = emptyScrapeStats();
  try {
    return await scrape(progress, {}, reporter, stats);
  } catch (e) {
    if (!(e instanceof RateLimitedError)) throw e;
    stats.errors++;
    progress("LinkedIn rate limit (HTTP 429). Going on with the other sources…");
    return scrape(progress, { skipLinkedin: true }, reporter, stats);
  }
}

/** Counts one inserted LinkedIn or remote-board job; an insert that hit an existing row counts as already known. */
function countInsert(stats: ScrapeStats, node: NodeReporter, id: number | null, reason: string | null) {
  if (!id) {
    stats.known++;
    node.count("known");
  } else if (reason) {
    stats.filtered++;
    tallyReason(stats, reason);
    node.count("filtered", 1, reason);
  } else {
    stats.inserted++;
    node.count("inserted");
    node.job(id);
  }
}

/**
 * LinkedIn search in TrackJob's browser profile, signed in as you. One results page
 * per query and a capped number of job pages, with pauses: it is your account.
 */
async function scrapeLinkedinSession(queries: SearchConfig["queries"], cfg: SearchConfig, stats: ScrapeStats, progress: Progress, reporter: Reporter) {
  const { LoginNeededError, openLinkedinSession } = await import("./scraper/session");
  const limit = cfg.extraSources.sessionFallback.maxSearches;
  const node = reporter.node("linkedin_login");
  const extra = { searchesUsed: 0, maxSearches: limit };
  node.state("running", undefined, extra);
  const fail = (e: unknown, msg: string) => {
    stats.errors++;
    progress(msg);
    node.error(msg);
    node.state(e instanceof LoginNeededError ? "login_needed" : "failed", undefined, extra);
  };
  let session;
  try {
    session = await openLinkedinSession();
  } catch (e) {
    fail(e, e instanceof LoginNeededError ? e.message : `LinkedIn (your login) failed — ${(e as Error).message.slice(0, 200)}`);
    return;
  }
  let details = 0;
  try {
    for (const q of queries.slice(0, limit)) {
      await reporter.checkStop();
      progress(`LinkedIn (your login) — "${q.keywords}" in ${q.location}${q.remoteOnly ? " (remote)" : ""}`);
      node.progress(`"${q.keywords}" in ${q.location}${q.remoteOnly ? " (remote)" : ""}`);
      extra.searchesUsed++;
      const cards = await session.search(q.keywords, q.location, cfg, q.remoteOnly);
      for (const card of cards) {
        stats.seen++;
        node.count("seen");
        if (await repo.jobExists("linkedin", card.externalId)) {
          stats.known++;
          node.count("known");
          continue;
        }
        if (await repo.findDuplicate(card.company, card.title, card.postedAt)) {
          stats.duplicates++;
          node.count("duplicates");
          continue;
        }
        const early = filterReason({ title: card.title, company: card.company }, { ...cfg, requireAnyKeywords: [], excludeDescriptionKeywords: [] });
        // Job pages are the costly part: at most two per search on average. The rest get their text from `pnpm enrich:linkedin`.
        const detail = !early && details < limit * 2 ? (details++, await session.detail(card.externalId)) : null;
        const job = {
          source: "linkedin",
          external_id: card.externalId,
          url: card.url,
          apply_type: detail?.applyType ?? ("unknown" as const),
          title: card.title,
          company: card.company,
          company_url: null,
          company_logo: card.companyLogo,
          location: card.location,
          employment_type: null,
          seniority: null,
          industries: null,
          job_function: null,
          description_html: detail?.descriptionHtml ?? null,
          description_text: detail?.descriptionText ?? null,
          posted_at: null,
          applicants: null,
          salary: card.salary,
          search_query: `${q.keywords} @ ${q.location}${q.remoteOnly ? " (remote)" : ""} · signed in`,
        };
        const reason = early ?? (detail?.closed ? "no longer accepting applications" : null) ?? (detail ? filterReason(job, cfg) : null);
        const id = await repo.insertJob({ ...job, filter_reason: reason, hunt_run_id: reporter.runId, source_node: "linkedin_login" });
        countInsert(stats, node, id, reason);
      }
    }
    node.state("done", undefined, extra);
  } catch (e) {
    if (e instanceof StopRequested) throw e;
    fail(e, e instanceof LoginNeededError ? e.message : `LinkedIn (your login) stopped — ${(e as Error).message.split("\n")[0].slice(0, 200)}`);
  } finally {
    await session.close();
  }
}

export type ScrapeStats = {
  /** Jobs that passed the keyword/date pre-filters (see `dropped`). */
  seen: number;
  inserted: number;
  filtered: number;
  duplicates: number;
  errors: number;
  /** Already in TrackJob by source + external id (not counted anywhere before). */
  known: number;
  /** Dropped before `seen` by the keyword, posted-window or age pre-filters. */
  dropped: number;
  /** Why jobs were filtered or dropped, with counts. */
  reasons: Record<string, number>;
  /** Per remote board: fetched from the feed → matched your keywords/date → new and kept. Shows which boards are worth keeping on. */
  boards?: Record<string, { fetched: number; matched: number; inserted: number; skipped: number }>;
};

/** International remote boards: keyword + region + date filters, then the same rules as LinkedIn jobs. */
async function scrapeRemoteBoards(cfg: SearchConfig, stats: ScrapeStats, progress: Progress, reporter: Reporter) {
  const rb = cfg.remoteBoards;
  const keywords = [...new Set((rb.keywords.length ? rb.keywords : cfg.queries.filter((q) => q.enabled).map((q) => q.keywords)).map((k) => k.trim()).filter(Boolean))];
  if (!keywords.length) return;
  await reporter.checkStop();
  const node = reporter.node("remote");
  node.state("running");
  const { jobs, errors } = await fetchRemoteBoards(rb, keywords, progress);
  stats.errors += errors.length;
  for (const err of errors) {
    progress(`Remote board failed — ${err}`);
    node.error(err);
  }
  const boards: NonNullable<ScrapeStats["boards"]> = {};
  for (const src of rb.sources) boards[src] = { fetched: 0, matched: 0, inserted: 0, skipped: 0 };
  stats.boards = boards;
  for (const j of jobs) {
    const b = (boards[j.source] ??= { fetched: 0, matched: 0, inserted: 0, skipped: 0 });
    b.fetched++;
    const drop = !matchesKeywords(j, keywords)
      ? "no keyword in title"
      : !withinWindow(j.posted_at, cfg.postedWithin)
        ? "outside posted window"
        : cfg.maxJobAgeDays && j.posted_at && ageDays({ posted_at: j.posted_at, scraped_at: "" }) > cfg.maxJobAgeDays + 1
          ? "too old"
          : null;
    node.count("seen");
    if (drop) {
      stats.dropped++;
      tallyReason(stats, drop);
      node.count("filtered", 1, drop);
      continue;
    }
    b.matched++;
    stats.seen++;
    if (await repo.jobExists(j.source, j.external_id)) {
      stats.known++;
      node.count("known");
      continue;
    }
    if (await repo.findDuplicate(j.company, j.title, j.posted_at)) {
      stats.duplicates++;
      node.count("duplicates");
      continue;
    }
    const job = {
      source: j.source,
      external_id: j.external_id,
      url: j.url,
      apply_type: "external" as const,
      title: j.title,
      company: j.company || BOARD_LABEL[j.source],
      company_url: null,
      company_logo: j.company_logo,
      location: `Remote · ${j.region || "location not stated"}`,
      employment_type: j.employment_type,
      seniority: null,
      industries: null,
      job_function: null,
      description_html: j.description_html,
      description_text: j.description_text,
      posted_at: j.posted_at,
      applicants: null,
      salary: j.salary,
      search_query: `${BOARD_LABEL[j.source]} (remote)`,
    };
    const reason = openToRegion(j.region, rb) ? filterReason(job, cfg) : `remote region "${j.region}" excludes you`;
    const id = await repo.insertJob({ ...job, filter_reason: reason, hunt_run_id: reporter.runId, source_node: "remote" });
    if (id && reason) b.skipped++;
    else if (id) b.inserted++;
    countInsert(stats, node, id, reason);
  }
  for (const [board, v] of Object.entries(boards)) for (const [key, n] of Object.entries(v)) node.sub(BOARD_LABEL[board as keyof typeof BOARD_LABEL] ?? board, key, n);
  progress(
    `Remote boards: ${Object.entries(boards)
      .map(([k, v]) => `${BOARD_LABEL[k as keyof typeof BOARD_LABEL] ?? k} ${v.fetched}→${v.matched}→${v.inserted} new (${v.skipped} filtered)`)
      .join(" · ")}`,
  );
  node.state(errors.length ? (jobs.length ? "warn" : "failed") : "done");
}

/** Kalibrr, JobStreet, Glints, Threads and web search: same dedupe and filters as the other sources, counted per source. */
async function scrapeExtraSources(cfg: SearchConfig, stats: ScrapeStats, progress: Progress, reporter: Reporter) {
  const xs = cfg.extraSources;
  const keywords = [...new Set((xs.keywords.length ? xs.keywords : cfg.queries.filter((q) => q.enabled).map((q) => q.keywords)).map((k) => k.trim()).filter(Boolean))];
  const needFullAd: FullAdJob[] = [];
  const ctx = { cfg, keywords, stats, reporter, runId: reporter.runId, fullAds: needFullAd };
  let any = false;
  // Progress lines also go to the node that is running, as its "now doing" line.
  let current: NodeId | null = null;
  const both = xs.agentReach.enabled && xs.agentReach.web && xs.agentReach.threads;
  const tracked: Progress = (m) => {
    progress(m);
    if (!current) return;
    // agent-reach runs the web and Threads searches as one source.
    const node = both && (current === "web" || current === "threads") ? (/threads/i.test(m) ? "threads" : "web") : current;
    reporter.node(node).progress(m);
  };
  await fetchExtraSources(
    xs,
    keywords,
    cfg.postedWithin,
    tracked,
    async (node, jobs, errors, extra) => {
      const r = reporter.node(node);
      if (jobs.length || errors.length) {
        any = true;
        stats.boards ??= {};
      }
      stats.errors += errors.length;
      for (const err of errors) {
        progress(`Source failed — ${err}`);
        r.error(err);
      }
      await ingestSourceJobs(node, jobs, ctx);
      const status = errors.some((e) => e.includes("LOGIN_NEEDED")) ? "login_needed" : !errors.length ? "done" : jobs.length ? "warn" : "failed";
      r.state(status, undefined, extra);
      await reporter.checkStop();
    },
    {
      beforeSource: async (node) => {
        await reporter.checkStop();
        current = node;
        reporter.node(node).state("running");
      },
      checkStop: () => reporter.checkStop(),
    },
  );
  if (!any) return;
  // JobStreet and Glints search cards only have a teaser: fetch the full ad for the new jobs.
  if (needFullAd.length) {
    try {
      // Three seconds a page: Stop has to work here too, and the check keeps the run alive.
      const r = await enrichFullAds(needFullAd, progress, () => reporter.checkStop());
      if (r.failed || r.closed) progress(`Full job ads: ${r.updated} fetched, ${r.closed} closed (skipped), ${r.failed} failed (teaser kept)`);
    } catch (e) {
      if (e instanceof StopRequested) throw e;
      stats.errors++;
      progress(`Full job ads failed — ${(e as Error).message.slice(0, 200)}`);
    }
  }
  const boards = stats.boards ?? {};
  progress(
    `Extra sources: ${Object.entries(boards)
      .filter(([k]) => k in EXTRA_SOURCE_LABEL)
      .map(([k, v]) => `${EXTRA_SOURCE_LABEL[k as keyof typeof EXTRA_SOURCE_LABEL]} ${v.fetched}→${v.matched}→${v.inserted} new (${v.skipped} filtered)`)
      .join(" · ")}`,
  );
}

// ---------------------------------------------------------------------------
// Score
// ---------------------------------------------------------------------------

async function requireCv(): Promise<Cv> {
  const { cv } = await getProfile();
  if (!cv) throw new Error("No master CV yet. Add your CV on the Profile page first.");
  return cv;
}

/** Evidence scoring compares jobs against: the portfolio when configured, else the master CV. */
export async function candidateEvidence(): Promise<string> {
  const assets = await loadPortfolio();
  return assets ? portfolioEvidence(assets) : cvEvidence(await requireCv());
}

/** The master CV plus the skills you ticked in the settings. */
const cvEvidence = async (cv: Cv) => [cvToText(cv), await declaredSkills()].filter(Boolean).join("\n\n");

/**
 * Rate jobs with the AI assistant (the given ids, else up to 200 new unrated ones). Reports the `rate` node:
 * running, then done, warn (some calls failed) or failed (all failed, also thrown). An error that every
 * next call would hit too (the assistant is logged out or not installed) empties the queue, and so do
 * five calls in a row without any usable result (the quota is used up, the AI hangs, the database is down). A
 * `StopRequested` from the reporter stops all three workers and propagates.
 * `untried` and `error`: how many jobs an emptied queue left, and why it was emptied.
 */
export async function scoreJobs(progress: Progress, jobIds?: number[], reporter: Reporter = noopReporter) {
  const node = reporter.node("rate");
  node.state("running");
  const [evidence, automation] = await Promise.all([candidateEvidence(), getConfig("automation")]);
  const { shortlistMinScore } = automation;
  const jobs = jobIds?.length
    ? (await Promise.all(jobIds.map((id) => repo.getJob(id)))).filter((job): job is JobRow => !!job)
    : await repo.listJobs({ stages: ["new"], unscoredOnly: true, sort: "recent", limit: 200 });

  let done = 0;
  let failed = 0;
  let inARow = 0;
  let lastError = "";
  let stop: unknown = null;
  const shortlisted: number[] = [];
  const queue = [...jobs];
  progress(`Scored 0/${jobs.length}`);
  node.count("seen", jobs.length);
  // Another run (the worker, or `pnpm hunt`) may rate the same jobs meanwhile: skip any it already did.
  const startedAt = Date.now();
  const work = async (limit = Infinity) => {
    for (let n = 0; n < limit; n++) {
      const job = queue.shift();
      if (!job) break;
      try {
        await reporter.checkStop();
      } catch (e) {
        // Stop the other workers too: they finish the job they are on and take no new one.
        stop = e;
        queue.length = 0;
        break;
      }
      try {
        const latest = await repo.getJob(job.id);
        // Deleted meanwhile, or already rated.
        if (!latest || (latest.scored_at && Date.parse(latest.scored_at) >= startedAt)) {
          progress(`Scored ${++done}/${jobs.length}`);
          node.progress(`Scored ${done}/${jobs.length}`);
          continue;
        }
        const match = await scoreJob(job, evidence);
        await repo.saveMatch(job.id, match);
        inARow = 0;
        node.job(job.id);
        const fresh = await repo.getJob(job.id);
        if (fresh?.stage === "new" && match.score >= shortlistMinScore) {
          await repo.setStage(job.id, "shortlisted", `Match score ${match.score}`);
          shortlisted.push(job.id);
          node.sub("scores", "shortlisted");
        }
      } catch (e) {
        failed++;
        lastError = (e as Error).message;
        node.error(`${job.company} · ${job.title}: ${lastError.slice(0, 200)}`);
        // An unusable answer says something about this job, not about the next one.
        if (!(e instanceof AssistantError && e.kind === "answer")) inARow++;
        if (blocksEveryCall(e) || inARow >= 5) queue.length = 0;
        // The job can be gone, or the database: a missing history line must not end the other workers' run.
        await repo.addEvent(job.id, "system", `Scoring failed: ${lastError.slice(0, 300)}`).catch(() => {});
      }
      const note = `Scored ${++done}/${jobs.length}${failed ? ` · ${failed} failed` : ""}`;
      progress(note);
      node.progress(note);
    }
  };
  // The first call runs alone. An assistant CLI renews an expired login during a call; several
  // renewing the same login at once can make the provider revoke it. It also finds a dead login after one call.
  await work(1);
  await Promise.all([work(), work(), work()]);
  if (stop) throw stop;
  const untried = done < jobs.length ? `, ${jobs.length - done} not tried` : "";
  // Every call failing (e.g. the assistant is logged out) is a failed task, not a "done" one.
  if (failed > 0 && failed === done) {
    node.state("failed", `All ${failed} scoring calls failed${untried}`);
    throw new Error(`All ${failed} scoring calls failed${untried}: ${lastError.slice(0, 300)}`);
  }
  const result = { scored: done - failed, failed };
  node.state(failed ? "warn" : "done", failed ? `${failed} scoring calls failed${untried && `${untried}: ${lastError.slice(0, 200)}`}` : undefined, result);
  /** `shortlisted`: ids this call moved to Best matches. */
  return { ...result, shortlisted, ...(done < jobs.length ? { untried: jobs.length - done, error: lastError.slice(0, 300) } : {}) };
}

/** A `score` task whose queue was emptied half way: "done" would hide why the rest has no rating, and offer no "Coba lagi". */
export function wholeRating<T extends { scored: number; failed: number; untried?: number; error?: string }>(r: T): T {
  if (r.untried) throw new Error(`Scoring stopped after ${r.scored} rated, ${r.failed} failed, ${r.untried} not tried: ${r.error}`);
  return r;
}

// ---------------------------------------------------------------------------
// Tailor CV + cover letter
// ---------------------------------------------------------------------------

export async function tailor(jobId: number, progress: Progress) {
  const assets = await loadPortfolio();
  return assets ? tailorWithLibrary(jobId, assets, progress) : tailorMasterCv(jobId, progress);
}

/** Legacy path: rewrite the parsed master CV (used when no portfolio is configured). */
async function tailorMasterCv(jobId: number, progress: Progress) {
  const cv = await requireCv();
  const job = await repo.getJob(jobId);
  if (!job) throw new Error(`Job ${jobId} not found`);
  let match = repo.getMatch(job);
  if (!match) {
    progress("Scoring first…");
    match = await scoreJob(job, await cvEvidence(cv));
    await repo.saveMatch(job.id, match);
  }
  progress("Tailoring CV and writing cover letter…");
  const result = await tailorForJob(job, cv, match);
  const cvDocId = await repo.addDocument({
    job_id: jobId,
    kind: "cv",
    title: `CV for ${job.company}`,
    content: JSON.stringify(result.cv),
    changes_json: JSON.stringify(result.changes),
  });
  const clDocId = await repo.addDocument({ job_id: jobId, kind: "cover_letter", title: `Cover letter for ${job.company}`, content: result.coverLetter });
  progress("Rendering PDFs…");
  await renderDocument(cvDocId);
  await renderDocument(clDocId);
  if (await stillOpen(jobId)) await repo.setStage(jobId, "ready", "Tailored CV + cover letter generated");
  await repo.addEvent(jobId, "system", `Tailored documents generated (${result.changes.length} changes)`);
  return { cvDocId, clDocId };
}

/** Making a CV takes minutes. Meanwhile the user may have sent or skipped the job, and that must stay. */
async function stillOpen(jobId: number): Promise<boolean> {
  const now = await repo.getJob(jobId);
  return !!now && ["new", "shortlisted"].includes(now.stage);
}

/**
 * job-apply-cv flow: requirement map → CV2 from the content library → render →
 * coverage check → fix-up rounds until the checker passes (or rounds run out).
 */
async function tailorWithLibrary(jobId: number, assets: PortfolioAssets, progress: Progress) {
  const job = await repo.getJob(jobId);
  if (!job) throw new Error(`Job ${jobId} not found`);
  let match = repo.getMatch(job);
  if (!match) {
    progress("Scoring first…");
    match = await scoreJob(job, portfolioEvidence(assets));
    await repo.saveMatch(job.id, match);
  }

  progress("Mapping requirements and building the CV from your content library (a few minutes)…");
  const result = await tailorCv2(job, assets, match);
  const report: Cv2Report = { v: 2, base: result.base, changes: result.changes, spec: result.requirements, check: null, revisions: 0 };
  const cvDocId = await repo.addDocument({
    job_id: jobId,
    kind: "cv",
    title: `CV for ${job.company}`,
    content: JSON.stringify(result.cv),
    changes_json: JSON.stringify(report),
  });

  const maxRevisions = (await getConfig("tailoring")).maxRevisions;
  let check: CheckResult | null = null;
  for (let round = 0; ; round++) {
    progress(round ? `Re-rendering (round ${round})…` : "Rendering and checking coverage…");
    check = (await renderCv2Document(cvDocId)).check;
    if (!check || check.pass || round >= maxRevisions) break;
    progress(`Coverage ${check.covered}/${check.supportable}, ${check.failures.length} issue(s). Fixing (${round + 1}/${maxRevisions})…`);
    const doc = await repo.getDocument(cvDocId);
    if (!doc) throw new Error(`Document ${cvDocId} not found`);
    let fix;
    try {
      fix = await reviseCv2(job, assets, cv2Schema.parse(JSON.parse(doc.content)), report.spec, check);
    } catch (error) {
      const message = (error as Error).message.slice(0, 240);
      progress(`Revision round failed; keeping the valid draft (${message})`);
      report.changes.push(`Perbaikan otomatis ke-${round + 1} gagal, jadi versi sebelumnya yang dipakai.`);
      await repo.updateDocument(cvDocId, { changes_json: JSON.stringify({ ...report, check }) });
      break;
    }
    // The user saved this CV while the AI was fixing it: their text stays.
    if ((await repo.getDocument(cvDocId))?.content !== doc.content) break;
    report.changes = [...report.changes, ...fix.changes.map((c) => `Perbaikan ${round + 1}: ${c}`)];
    report.revisions = round + 1;
    await repo.updateDocument(cvDocId, { content: JSON.stringify(fix.cv), changes_json: JSON.stringify({ ...report, check }) });
  }

  const clDocId = await repo.addDocument({ job_id: jobId, kind: "cover_letter", title: `Cover letter for ${job.company}`, content: result.coverLetter });
  await renderDocument(clDocId);
  if (result.email) {
    const e = result.email;
    await repo.addDocument({
      job_id: jobId,
      kind: "message",
      title: `Application email: ${e.subject}`,
      content: [`To: ${e.to}`, ...(e.cc ? [`Cc: ${e.cc}`] : []), `Subject: ${e.subject}`, `Attachments: ${e.attachments.join(", ")}`, "", e.body].join("\n"),
    });
  }

  const coverage = check ? `coverage ${check.covered}/${check.supportable}${check.pass ? "" : `, ${check.failures.length} unresolved`}, ${check.gaps} gap(s)` : "not checked";
  if (await stillOpen(jobId)) await repo.setStage(jobId, "ready", `Tailored CV (${coverage}) + cover letter generated`);
  await repo.addEvent(jobId, "system", `CV built from content library, base "${result.base}": ${coverage}${result.email ? "; application email drafted" : ""}`);
  return { cvDocId, clDocId, coverage: check };
}

/** Render a CV2 document to PDF and re-run the coverage check against its stored requirements. */
async function renderCv2Document(docId: number): Promise<{ pdf: string; check: CheckResult | null }> {
  const doc = await repo.getDocument(docId);
  if (!doc) throw new Error(`Document ${docId} not found`);
  const cv = cv2Schema.parse(safeJson(doc.content));
  const stem = cv.meta.fileName.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 80) || "CV";
  // Per-document folder: the recruiter-facing file name stays clean and versions don't overwrite each other.
  const pdf = await htmlToPdf(renderCv2Html(cv), path.join(`job-${doc.job_id}`, `doc-${doc.id}`, `${stem}.pdf`));
  if ((await repo.getDocument(docId))?.content !== doc.content) return renderCv2Document(docId);
  const report = readCv2Report(doc.changes_json);
  const check = report ? checkCv2(cv, report.spec, pdfPageCount(pdf)) : null;
  await repo.updateDocument(docId, { pdf_path: pdf, ...(report ? { changes_json: JSON.stringify({ ...report, check }) } : {}) });
  return { pdf, check };
}

export async function renderDocument(docId: number): Promise<string> {
  const doc = await repo.getDocument(docId);
  if (!doc) throw new Error(`Document ${docId} not found`);
  if (doc.kind === "cv" && isCv2(safeJson(doc.content))) return (await renderCv2Document(docId)).pdf;
  const [job, llm, applicant, profile] = await Promise.all([
    repo.getJob(doc.job_id), getConfig("llm"), getConfig("applicant"), getProfile(),
  ]);
  if (!job) throw new Error(`Job ${doc.job_id} not found`);
  const name = applicant.fullName || profile.cv?.name || "Candidate";
  let html: string;
  let file: string;
  if (doc.kind === "cv") {
    const cv = cvSchema.parse(safeJson(doc.content));
    html = renderCvHtml(cv, cvLanguage(llm.documentLanguage, repo.getMatch(job)?.language));
    file = cvFileName(cv.name || name, job.company, job.id, "CV");
  } else {
    html = renderCoverLetterHtml(doc.content, (await cvLetterName(job.id)) ?? name);
    file = cvFileName(name, job.company, job.id, "Cover_Letter");
  }
  // A folder per version, as in renderCv2Document: "Bikin ulang" used to write over the PDF of the version before.
  const pdf = await htmlToPdf(html, path.join(`job-${doc.job_id}`, `doc-${doc.id}`, file));
  // Saved again meanwhile: this PDF is of the old text.
  if ((await repo.getDocument(docId))?.content !== doc.content) return renderDocument(docId);
  await repo.updateDocument(docId, { pdf_path: pdf });
  return pdf;
}

/** Name on the cover letter: the tailored CV2 header when there is one. */
async function cvLetterName(jobId: number): Promise<string | null> {
  const cv = await repo.latestDocument(jobId, "cv");
  const parsed = cv ? cv2Schema.safeParse(safeJson(cv.content)) : null;
  return parsed?.success ? parsed.data.header.name : null;
}

// ---------------------------------------------------------------------------
// Full scheduled pipeline
// ---------------------------------------------------------------------------

/**
 * The scheduled pipeline: expire stale jobs → scrape → rate → auto-tailor. Reports to the
 * hunt graph: `expire`, the source nodes, `rate`, `tailor_notify`; Re-check and Fill descriptions
 * are not part of it and show as skipped.
 */
export async function runPipeline(progress: Progress, reporter: Reporter = noopReporter) {
  const [auto, profile, tailoring] = await Promise.all([getConfig("automation"), getProfile(), getConfig("tailoring")]);
  const expire = reporter.node("expire");
  expire.state("running");
  const expired = await expireStaleJobs();
  if (expired) progress(`Moved ${expired} old or closed job(s) to Skipped`);
  expire.count("filtered", expired, expired ? "old or closed" : undefined);
  expire.state("done", expired ? `Moved ${expired} to Skipped` : undefined, { expired });
  await reporter.checkStop();
  const scraped = await scrapeAll(progress, reporter);
  reporter.node("refilter").state("skipped", "not part of the scheduled pipeline");
  reporter.node("enrich").state("skipped", "not part of the scheduled pipeline");
  let scored: { scored: number; failed: number; shortlisted?: number[]; untried?: number; error?: string } = { scored: 0, failed: 0 };
  const tailored: number[] = [];
  let tailorFailed = 0;
  let tailorError = "";
  const tn = reporter.node("tailor_notify");
  const sl = reporter.node("shortlist");
  if (auto.autoScore && (profile.cv || tailoring.portfolioDir.trim())) {
    await reporter.checkStop();
    scored = await scoreJobs(progress, undefined, reporter);
    // Shortlist: the jobs this run's rating moved to Best matches.
    sl.state("running");
    for (const id of scored.shortlisted ?? []) sl.job(id);
    sl.state("done", undefined, { shortlisted: scored.shortlisted?.length ?? 0 });
    await reporter.checkStop();
    tn.state("running");
    const shortlisted = await repo.listJobs({ stages: ["shortlisted"], minScore: auto.autoTailorMinScore, sort: "score", limit: 50 });
    const withDocuments = await Promise.all(shortlisted.map(async (job) => ({ job, cv: await repo.latestDocument(job.id, "cv") })));
    const candidates = withDocuments.filter(({ cv }) => !cv).map(({ job }) => job).slice(0, auto.maxTailorPerRun);
    for (const j of candidates) {
      await reporter.checkStop();
      tn.progress(`Tailoring ${j.company} · ${j.title}`);
      try {
        // Each tailoring step also goes to the graph, so a long tailoring run does not look dead.
        await tailor(j.id, (m) => {
          progress(`[${j.company}] ${m}`);
          tn.progress(`${j.company}: ${m}`);
        });
        tailored.push(j.id);
        tn.job(j.id);
      } catch (e) {
        tailorFailed++;
        tailorError = (e as Error).message.slice(0, 300);
        tn.error(`${j.company}: ${(e as Error).message.slice(0, 200)}`);
        await repo.addEvent(j.id, "system", `Tailoring failed: ${(e as Error).message.slice(0, 300)}`).catch(() => {});
        if (blocksEveryCall(e)) break;
      }
    }
  } else {
    reporter.node("rate").state("skipped", "auto-rating is off or there is no CV");
    sl.state("skipped", "auto-rating is off or there is no CV");
    tn.state("running");
  }
  tn.state(tailorFailed ? "warn" : "done", tailorFailed ? `${tailorFailed} tailoring runs failed` : undefined, { tailored: tailored.length });
  return { expired, scraped, scored, tailored: tailored.length, ...(tailorFailed ? { tailorFailed, tailorError } : {}) };
}

// ---------------------------------------------------------------------------
// Interview prep
// ---------------------------------------------------------------------------

export async function prep(jobId: number, stage: string | undefined, progress: Progress) {
  const cv = await requireCv();
  const job = await repo.getJob(jobId);
  if (!job) throw new Error(`Job ${jobId} not found`);
  progress(`Researching ${job.company} and building your prep pack (takes a few minutes)…`);
  const pack = await buildPrepPack(job, cv, stage ?? job.stage, repo.getMatch(job));
  const id = await repo.addPrep(jobId, stage ?? job.stage, pack);
  await repo.addEvent(jobId, "system", "Interview prep pack ready");
  return { prepId: id };
}

// ---------------------------------------------------------------------------
// Profile import
// ---------------------------------------------------------------------------

export async function importCv(payload: { rawText?: string; pdfPath?: string }, progress: Progress) {
  let text = payload.rawText ?? "";
  if (payload.pdfPath) {
    progress("Extracting text from PDF…");
    const buf = new Uint8Array(fs.readFileSync(payload.pdfPath));
    const pdf = await getDocumentProxy(buf);
    const { text: pages } = await extractText(pdf, { mergePages: true });
    text = String(pages);
    // A CV says "LinkedIn | GitHub": the addresses behind the words are not in its text.
    const { links } = await extractLinks(pdf);
    if (text.trim() && links.length) text += `\n\nLinks in the file:\n${[...new Set(links)].join("\n")}`;
  }
  if (!text.trim()) throw new Error("CV text is empty.");
  progress("Structuring your CV with AI…");
  const cv = await parseCv(text);
  // An empty answer has the right form. Storing it would wipe the CV you have now.
  if (!cv.experience.length && !cv.projects.length && !cv.education.length && !cv.skills.length) throw new Error("The AI found no CV in that text.");
  await setProfile({ cv, rawText: text });
  return { name: cv.name, experience: cv.experience.length };
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export async function message(jobId: number, kind: MessageKind, context: string) {
  const cv = await requireCv();
  const job = await repo.getJob(jobId);
  if (!job) throw new Error(`Job ${jobId} not found`);
  const msg = await writeMessage(job, cv, kind, context, repo.getMatch(job));
  const id = await repo.addDocument({
    job_id: jobId,
    kind: "message",
    title: `${kind.replace("_", " ")}${msg.subject ? `: ${msg.subject}` : ""}`,
    content: msg.subject ? `Subject: ${msg.subject}\n\n${msg.body}` : msg.body,
  });
  return { docId: id };
}

// ---------------------------------------------------------------------------
// Networking small talk
// ---------------------------------------------------------------------------

export async function outreach(contactId: number, step: OutreachStep | null, context: string): Promise<{ contactId: number; step: OutreachStep; options: number }> {
  const cv = await requireCv();
  const contact = await repo.getContact(contactId);
  if (!contact) throw new Error(`Contact ${contactId} not found`);
  const job = await repo.getJob(contact.job_id);
  if (!job) throw new Error(`Job ${contact.job_id} not found`);
  const thread = readThread(contact);
  const chosen = step ?? nextStep(thread);
  const draft = await writeOutreach({
    job,
    cv,
    match: repo.getMatch(job),
    contact: { name: contact.name, title: contact.title, relation: asRelation(contact.relation), profileText: contact.profile_text },
    thread,
    step: chosen,
    context,
  });
  // Renamed meanwhile: these drafts greet the old name.
  const now = await repo.getContact(contactId);
  if (now && now.name !== contact.name) return outreach(contactId, step, context);
  // LinkedIn rejects longer invitation notes; keep the ones that fit when any do.
  const fitting = draft.options.filter((o) => o.text.length <= CONNECT_NOTE_MAX);
  const options = chosen === "connect" && fitting.length ? fitting : draft.options;
  const stored: StoredSuggestions = { ...draft, options, step: chosen, at: new Date().toISOString() };
  await repo.updateContact(contactId, { suggestions_json: JSON.stringify(stored) });
  return { contactId, step: chosen, options: options.length };
}
