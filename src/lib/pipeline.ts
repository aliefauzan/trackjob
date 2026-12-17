import fs from "node:fs";
import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";
import { BOARD_LABEL, EXTRA_SOURCE_LABEL, type SearchConfig } from "./config";
import { ageDays, expireStaleJobs, filterReason, looksRemote } from "./filters";
import { checkCv2, cv2Schema, isCv2, readCv2Report, renderCv2Html, type CheckResult, type Cv2Report } from "./cv/cv2";
import { cvFileName, htmlToPdf, pdfPageCount } from "./cv/pdf";
import { loadPortfolio, portfolioEvidence, type PortfolioAssets } from "./cv/portfolio";
import { renderCoverLetterHtml, renderCvHtml } from "./cv/render";
import { buildPrepPack, cvToText, parseCv, reviseCv2, scoreJob, tailorCv2, tailorForJob, writeMessage, writeOutreach, type MessageKind } from "./llm/prompts";
import { asRelation, CONNECT_NOTE_MAX, nextStep, readThread, type OutreachStep, type StoredSuggestions } from "./outreach";
import * as repo from "./repo";
import { fetchDetail, politeDelay, RateLimitedError, searchPage } from "./scraper/linkedin";
import { fetchRemoteBoards, matchesKeywords, openToRegion, withinWindow } from "./scraper/remote";
import { fetchExtraSources } from "./scraper/sources";
import { getConfig, getProfile, setProfile, safeJson } from "./settings";
import { cvSchema, type Cv, type JobRow } from "./types";
import { runApplyAssistant } from "./apply/linkedin";
import { notifyQueue } from "./notify";
import { enrichFullAds, FULL_AD_SOURCES, type FullAdJob } from "./scraper/full-ads";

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

export async function scrape(progress: Progress, overrides: ScrapeOverrides = {}) {
  const [saved, automation] = await Promise.all([getConfig("search"), getConfig("automation")]);
  const cfg: SearchConfig = { ...saved, ...overrides.search };
  if (overrides.linkedinOnly) {
    cfg.remoteBoards = { ...cfg.remoteBoards, enabled: false };
    cfg.extraSources = { ...cfg.extraSources, kalibrr: false, jobstreet: false, glintsBrowser: false, firecrawl: { ...cfg.extraSources.firecrawl, glints: false, threads: false, webQueries: [] }, agentReach: { ...cfg.extraSources.agentReach, enabled: false }, gigs: false };
  }
  const { requestDelayMs } = automation;
  const stats: ScrapeStats = { seen: 0, inserted: 0, filtered: 0, duplicates: 0, errors: 0 };
  const queries = overrides.skipLinkedin ? [] : cfg.queries.filter((q) => q.enabled);
  const xs = cfg.extraSources;
  const anyExtra = xs.kalibrr || xs.jobstreet || xs.glintsBrowser || xs.firecrawl.glints || xs.firecrawl.threads || xs.firecrawl.webQueries.length > 0 || xs.agentReach.enabled || xs.gigs || (xs.ats.enabled && xs.ats.companies.length > 0) || Object.values(xs.boards).some(Boolean);
  if (!queries.length && !cfg.remoteBoards.enabled && !anyExtra && !overrides.skipLinkedin) throw new Error("No enabled search queries. Add one in Settings.");

  let current = 0;
  try {
  for (const [qi, q] of queries.entries()) {
    current = qi;
    for (let page = 0; page < cfg.maxPagesPerQuery; page++) {
      progress(`"${q.keywords}" in ${q.location}${q.remoteOnly ? " (remote)" : ""} — page ${page + 1}/${cfg.maxPagesPerQuery}`);
      let cards;
      try {
        cards = await searchPage(q.keywords, q.location, cfg, page, q.remoteOnly);
      } catch (e) {
        if (e instanceof RateLimitedError) throw e;
        stats.errors++;
        break;
      }
      if (!cards.length) break;

      for (const card of cards) {
        stats.seen++;
        if (await repo.jobExists("linkedin", card.externalId)) continue;
        if (await repo.findDuplicate(card.company, card.title)) {
          stats.duplicates++;
          continue;
        }
        // Already past the age limit (LinkedIn's "past week" is approximate): not worth a request.
        if (cfg.maxJobAgeDays && card.postedAt && ageDays({ posted_at: card.postedAt, scraped_at: "" }) > cfg.maxJobAgeDays + 1) {
          stats.filtered++;
          continue;
        }
        // Cheap title/company filter before spending a request on the detail page.
        const early = filterReason({ title: card.title, company: card.company }, { ...cfg, requireAnyKeywords: [], excludeDescriptionKeywords: [] });
        let detail = null;
        if (!early) {
          await politeDelay(requestDelayMs);
          try {
            detail = await fetchDetail(card.externalId);
          } catch (e) {
            if (e instanceof RateLimitedError) throw e;
            stats.errors++;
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
        const reason = early ?? (detail?.closed ? "no longer accepting applications" : null) ?? filterReason(job, cfg) ?? (q.remoteOnly && detail && !looksRemote(job) ? "not remote (LinkedIn ignored the remote filter)" : null);
        const id = await repo.insertJob({ ...job, filter_reason: reason });
        if (id && reason) stats.filtered++;
        else if (id) stats.inserted++;
      }
      await politeDelay(requestDelayMs);
    }
  }
  } catch (e) {
    // LinkedIn's guest pages are rate limited: finish the remaining queries signed in as you, then go on with the other sources.
    if (!(e instanceof RateLimitedError) || !xs.sessionFallback.linkedin) throw e;
    progress(`LinkedIn rate limit (HTTP 429). Searching the remaining ${queries.length - current} queries with your LinkedIn login…`);
    await scrapeLinkedinSession(queries.slice(current), cfg, stats, progress);
  }
  if (cfg.remoteBoards.enabled) await scrapeRemoteBoards(cfg, stats, progress);
  await scrapeExtraSources(cfg, stats, progress);
  return stats;
}

/**
 * LinkedIn search in TrackJob's browser profile, signed in as you. One results page
 * per query and a capped number of job pages, with pauses: it is your account.
 */
async function scrapeLinkedinSession(queries: SearchConfig["queries"], cfg: SearchConfig, stats: ScrapeStats, progress: Progress) {
  const { LoginNeededError, openLinkedinSession } = await import("./scraper/session");
  const limit = cfg.extraSources.sessionFallback.maxSearches;
  let session;
  try {
    session = await openLinkedinSession();
  } catch (e) {
    stats.errors++;
    progress(e instanceof LoginNeededError ? e.message : `LinkedIn (your login) failed — ${(e as Error).message.slice(0, 200)}`);
    return;
  }
  let details = 0;
  try {
    for (const q of queries.slice(0, limit)) {
      progress(`LinkedIn (your login) — "${q.keywords}" in ${q.location}${q.remoteOnly ? " (remote)" : ""}`);
      const cards = await session.search(q.keywords, q.location, cfg, q.remoteOnly);
      for (const card of cards) {
        stats.seen++;
        if (await repo.jobExists("linkedin", card.externalId)) continue;
        if (await repo.findDuplicate(card.company, card.title)) {
          stats.duplicates++;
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
        const id = await repo.insertJob({ ...job, filter_reason: reason });
        if (id && reason) stats.filtered++;
        else if (id) stats.inserted++;
      }
    }
  } catch (e) {
    stats.errors++;
    progress(e instanceof LoginNeededError ? e.message : `LinkedIn (your login) stopped — ${(e as Error).message.split("\n")[0].slice(0, 200)}`);
  } finally {
    await session.close();
  }
}

type ScrapeStats = {
  seen: number;
  inserted: number;
  filtered: number;
  duplicates: number;
  errors: number;
  /** Per remote board: fetched from the feed → matched your keywords/date → new and kept. Shows which boards are worth keeping on. */
  boards?: Record<string, { fetched: number; matched: number; inserted: number; skipped: number }>;
};

/** International remote boards: keyword + region + date filters, then the same rules as LinkedIn jobs. */
async function scrapeRemoteBoards(cfg: SearchConfig, stats: ScrapeStats, progress: Progress) {
  const rb = cfg.remoteBoards;
  const keywords = [...new Set((rb.keywords.length ? rb.keywords : cfg.queries.filter((q) => q.enabled).map((q) => q.keywords)).map((k) => k.trim()).filter(Boolean))];
  if (!keywords.length) return;
  const { jobs, errors } = await fetchRemoteBoards(rb, keywords, progress);
  stats.errors += errors.length;
  for (const err of errors) progress(`Remote board failed — ${err}`);
  const boards: NonNullable<ScrapeStats["boards"]> = {};
  for (const src of rb.sources) boards[src] = { fetched: 0, matched: 0, inserted: 0, skipped: 0 };
  stats.boards = boards;
  for (const j of jobs) {
    const b = (boards[j.source] ??= { fetched: 0, matched: 0, inserted: 0, skipped: 0 });
    b.fetched++;
    if (!matchesKeywords(j, keywords) || !withinWindow(j.posted_at, cfg.postedWithin)) continue;
    if (cfg.maxJobAgeDays && j.posted_at && ageDays({ posted_at: j.posted_at, scraped_at: "" }) > cfg.maxJobAgeDays + 1) continue;
    b.matched++;
    stats.seen++;
    if (await repo.jobExists(j.source, j.external_id)) continue;
    if (await repo.findDuplicate(j.company, j.title)) {
      stats.duplicates++;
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
    const id = await repo.insertJob({ ...job, filter_reason: reason });
    if (id && reason) {
      stats.filtered++;
      b.skipped++;
    } else if (id) {
      stats.inserted++;
      b.inserted++;
    }
  }
  progress(
    `Remote boards: ${Object.entries(boards)
      .map(([k, v]) => `${BOARD_LABEL[k as keyof typeof BOARD_LABEL] ?? k} ${v.fetched}→${v.matched}→${v.inserted} new (${v.skipped} filtered)`)
      .join(" · ")}`,
  );
}

/** Sources that search by keyword: drop results whose title has none of your keywords. Social/web posts skip this. */
const KEYWORD_CHECKED = new Set(["kalibrr", "jobstreet", "glints", "greenhouse", "lever", "ashby", "dealls", "techinasia", "karirhub", "mycareersfuture"]);

/** Kalibrr, JobStreet, Glints, Threads and web search: same dedupe and filters as the other sources. */
async function scrapeExtraSources(cfg: SearchConfig, stats: ScrapeStats, progress: Progress) {
  const xs = cfg.extraSources;
  const keywords = [...new Set((xs.keywords.length ? xs.keywords : cfg.queries.filter((q) => q.enabled).map((q) => q.keywords)).map((k) => k.trim()).filter(Boolean))];
  const { jobs, errors } = await fetchExtraSources(xs, keywords, cfg.postedWithin, progress);
  if (!jobs.length && !errors.length) return;
  stats.errors += errors.length;
  for (const err of errors) progress(`Source failed — ${err}`);
  const boards = (stats.boards ??= {});
  const needFullAd: FullAdJob[] = [];
  for (const j of jobs) {
    const b = (boards[j.source] ??= { fetched: 0, matched: 0, inserted: 0, skipped: 0 });
    b.fetched++;
    if (KEYWORD_CHECKED.has(j.source) && !matchesKeywords(j, keywords)) continue;
    if (!withinWindow(j.posted_at, cfg.postedWithin)) continue;
    if (cfg.maxJobAgeDays && j.posted_at && ageDays({ posted_at: j.posted_at, scraped_at: "" }) > cfg.maxJobAgeDays + 1) continue;
    b.matched++;
    stats.seen++;
    if (await repo.jobExists(j.source, j.external_id)) continue;
    if (j.company && (await repo.findDuplicate(j.company, j.title))) {
      stats.duplicates++;
      continue;
    }
    const job = {
      source: j.source,
      external_id: j.external_id,
      url: j.url,
      apply_type: "external" as const,
      title: j.title,
      company: j.company || EXTRA_SOURCE_LABEL[j.source],
      company_url: null,
      company_logo: j.company_logo,
      location: j.location,
      employment_type: j.employment_type,
      seniority: null,
      industries: null,
      job_function: null,
      description_html: j.description_html,
      description_text: j.description_text,
      posted_at: j.posted_at,
      applicants: null,
      salary: j.salary,
      search_query: j.query,
    };
    const reason = filterReason(job, cfg);
    const id = await repo.insertJob({ ...job, filter_reason: reason });
    if (id && reason) {
      stats.filtered++;
      b.skipped++;
    } else if (id) {
      stats.inserted++;
      b.inserted++;
      if ((FULL_AD_SOURCES as readonly string[]).includes(j.source)) needFullAd.push({ id, source: j.source, stage: "new", external_id: j.external_id, url: j.url, employment_type: j.employment_type, salary: j.salary, job_function: null });
    }
  }
  // JobStreet and Glints search cards only have a teaser: fetch the full ad for the new jobs.
  if (needFullAd.length) {
    try {
      const r = await enrichFullAds(needFullAd, progress);
      if (r.failed || r.closed) progress(`Full job ads: ${r.updated} fetched, ${r.closed} closed (skipped), ${r.failed} failed (teaser kept)`);
    } catch (e) {
      stats.errors++;
      progress(`Full job ads failed — ${(e as Error).message.slice(0, 200)}`);
    }
  }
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
  return assets ? portfolioEvidence(assets) : cvToText(await requireCv());
}

export async function scoreJobs(progress: Progress, jobIds?: number[]) {
  const [evidence, automation] = await Promise.all([candidateEvidence(), getConfig("automation")]);
  const { shortlistMinScore } = automation;
  const jobs = jobIds?.length
    ? (await Promise.all(jobIds.map((id) => repo.getJob(id)))).filter((job): job is JobRow => !!job)
    : await repo.listJobs({ stages: ["new"], unscoredOnly: true, sort: "recent", limit: 200 });

  let done = 0;
  let failed = 0;
  let lastError = "";
  const queue = [...jobs];
  progress(`Scored 0/${jobs.length}`);
  // Another run (the worker, or `pnpm hunt`) may rate the same jobs meanwhile: skip any it already did.
  const startedAt = Date.now();
  const workers = Array.from({ length: 3 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try {
        const latest = await repo.getJob(job.id);
        if (latest?.scored_at && Date.parse(latest.scored_at) >= startedAt) {
          progress(`Scored ${++done}/${jobs.length}`);
          continue;
        }
        const match = await scoreJob(job, evidence);
        await repo.saveMatch(job.id, match);
        const fresh = await repo.getJob(job.id);
        if (fresh?.stage === "new" && match.score >= shortlistMinScore) {
          await repo.setStage(job.id, "shortlisted", `Match score ${match.score}`);
        }
      } catch (e) {
        failed++;
        lastError = (e as Error).message;
        await repo.addEvent(job.id, "system", `Scoring failed: ${lastError.slice(0, 300)}`);
      }
      progress(`Scored ${++done}/${jobs.length}`);
    }
  });
  await Promise.all(workers);
  // Every call failing (e.g. the Claude CLI is logged out) is a failed task, not a "done" one.
  if (jobs.length > 0 && failed === jobs.length) throw new Error(`All ${failed} scoring calls failed: ${lastError.slice(0, 300)}`);
  return { scored: done - failed, failed };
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
    match = await scoreJob(job, cvToText(cv));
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
  if (["new", "shortlisted"].includes(job.stage)) await repo.setStage(jobId, "ready", "Tailored CV + cover letter generated");
  await repo.addEvent(jobId, "system", `Tailored documents generated (${result.changes.length} changes)`);
  return { cvDocId, clDocId };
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
      report.changes.push(`Automatic fix round ${round + 1} was skipped because the AI response was invalid.`);
      await repo.updateDocument(cvDocId, { changes_json: JSON.stringify({ ...report, check }) });
      break;
    }
    report.changes = [...report.changes, ...fix.changes.map((c) => `Fix round ${round + 1}: ${c}`)];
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
  if (["new", "shortlisted"].includes(job.stage)) await repo.setStage(jobId, "ready", `Tailored CV (${coverage}) + cover letter generated`);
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
  const report = readCv2Report(doc.changes_json);
  const check = report ? checkCv2(cv, report.spec, pdfPageCount(pdf)) : null;
  await repo.updateDocument(docId, { pdf_path: pdf, ...(report ? { changes_json: JSON.stringify({ ...report, check }) } : {}) });
  return { pdf, check };
}

export async function renderDocument(docId: number) {
  const doc = await repo.getDocument(docId);
  if (!doc) throw new Error(`Document ${docId} not found`);
  if (doc.kind === "cv" && isCv2(safeJson(doc.content))) return (await renderCv2Document(docId)).pdf;
  const [job, llm, applicant, profile] = await Promise.all([
    repo.getJob(doc.job_id), getConfig("llm"), getConfig("applicant"), getProfile(),
  ]);
  if (!job) throw new Error(`Job ${doc.job_id} not found`);
  const lang = repo.getMatch(job)?.language === "id" && llm.documentLanguage !== "en" ? "id" : "en";
  const name = applicant.fullName || profile.cv?.name || "Candidate";
  let html: string;
  let file: string;
  if (doc.kind === "cv") {
    const cv = cvSchema.parse(safeJson(doc.content));
    html = renderCvHtml(cv, llm.documentLanguage === "id" ? "id" : lang);
    file = cvFileName(cv.name || name, job.company, job.id, "CV");
  } else {
    html = renderCoverLetterHtml(doc.content, (await cvLetterName(job.id)) ?? name);
    file = cvFileName(name, job.company, job.id, "Cover_Letter");
  }
  const pdf = await htmlToPdf(html, file);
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

export async function runPipeline(progress: Progress) {
  const [auto, profile, tailoring, search] = await Promise.all([
    getConfig("automation"), getProfile(), getConfig("tailoring"), getConfig("search"),
  ]);
  const expired = await expireStaleJobs();
  if (expired) progress(`Moved ${expired} job(s) older than ${search.maxJobAgeDays} days to Skipped`);
  const scraped = await scrape(progress);
  let scored = { scored: 0, failed: 0 };
  const tailored: number[] = [];
  if (auto.autoScore && (profile.cv || tailoring.portfolioDir.trim())) {
    scored = await scoreJobs(progress);
    const shortlisted = await repo.listJobs({ stages: ["shortlisted"], minScore: auto.autoTailorMinScore, sort: "score", limit: 50 });
    const withDocuments = await Promise.all(shortlisted.map(async (job) => ({ job, cv: await repo.latestDocument(job.id, "cv") })));
    const candidates = withDocuments.filter(({ cv }) => !cv).map(({ job }) => job).slice(0, auto.maxTailorPerRun);
    for (const j of candidates) {
      try {
        await tailor(j.id, (m) => progress(`[${j.company}] ${m}`));
        tailored.push(j.id);
      } catch (e) {
        await repo.addEvent(j.id, "system", `Tailoring failed: ${(e as Error).message.slice(0, 300)}`);
      }
    }
  }
  await notifyQueue(tailored, progress);
  return { expired, scraped, scored, tailored: tailored.length };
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
// Apply assistant
// ---------------------------------------------------------------------------

export async function apply(jobId: number, progress: Progress) {
  const job = await repo.getJob(jobId);
  if (!job) throw new Error(`Job ${jobId} not found`);
  const [cvDoc, clDoc] = await Promise.all([repo.latestDocument(jobId, "cv"), repo.latestDocument(jobId, "cover_letter")]);
  const outcome = await runApplyAssistant(
    job,
    { cvPdf: cvDoc?.pdf_path ?? null, coverLetterPdf: clDoc?.pdf_path ?? null },
    progress,
  );
  if (outcome.status === "submitted") {
    await repo.setStage(jobId, "applied", "Submitted via LinkedIn Easy Apply");
  } else {
    await repo.addEvent(jobId, "system", `Apply assistant: ${outcome.message}`);
  }
  if (outcome.unknownQuestions.length) {
    await repo.addEvent(jobId, "system", `New screening questions saved to Answer Bank: ${[...new Set(outcome.unknownQuestions)].join(" | ").slice(0, 600)}`);
  }
  return outcome;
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
  }
  if (!text.trim()) throw new Error("CV text is empty.");
  progress("Structuring your CV with Claude…");
  const cv = await parseCv(text);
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

export async function outreach(contactId: number, step: OutreachStep | null, context: string) {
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
  // LinkedIn rejects longer invitation notes; keep the ones that fit when any do.
  const fitting = draft.options.filter((o) => o.text.length <= CONNECT_NOTE_MAX);
  const options = chosen === "connect" && fitting.length ? fitting : draft.options;
  const stored: StoredSuggestions = { ...draft, options, step: chosen, at: new Date().toISOString() };
  await repo.updateContact(contactId, { suggestions_json: JSON.stringify(stored) });
  return { contactId, step: chosen, options: options.length };
}
