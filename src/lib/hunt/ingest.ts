import { EXTRA_SOURCE_LABEL, type SearchConfig } from "../config";
import { ageDays, filterReason } from "../filters";
import type { ScrapeStats } from "../pipeline";
import * as repo from "../repo";
import { FULL_AD_SOURCES, type FullAdJob } from "../scraper/full-ads";
import { matchesKeywords, withinWindow } from "../scraper/remote";
import type { SourceJob } from "../scraper/sources";
import type { Reporter } from "./reporter";
import type { NodeCounts, NodeId } from "./types";

/** Sources that search by keyword: drop results whose title has none of your keywords. Social/web posts skip this. */
const KEYWORD_CHECKED = new Set(["kalibrr", "jobstreet", "glints", "greenhouse", "lever", "ashby", "dealls", "techinasia", "karirhub", "mycareersfuture"]);
/** Of those, the ones that list every open job of a company instead of answering a search. */
const CAREER_BOARDS = new Set(["greenhouse", "lever", "ashby"]);
/** Software roles under another name ("Web Developer", "IT Programmer", "QA Tester") that a board gave for your keywords. */
const SOFTWARE_TITLE = /\b(web|mobile|apps?|application|software|it|erp|front[- ]?end|back[- ]?end)\b.*\b(developer|programmer|engineer|quality assurance)\b|\bprogrammer\b|\bqa\b/i;

export interface IngestContext {
  cfg: SearchConfig;
  keywords: string[];
  stats: ScrapeStats;
  reporter: Reporter;
  runId: number | null;
  /** New JobStreet and Glints jobs land here: their search cards only have a teaser. */
  fullAds?: FullAdJob[];
}

/** Adds a filter reason to the run's ScrapeStats. */
export function tallyReason(stats: ScrapeStats, reason: string) {
  stats.reasons[reason] = (stats.reasons[reason] ?? 0) + 1;
}

/**
 * Dedupe, filter and insert one source's jobs; same rules for every extra source.
 * Each job counts once on the node: seen = inserted + known + duplicates + filtered.
 * Returns the ids of the new jobs that passed the filters.
 */
export async function ingestSourceJobs(node: NodeId, jobs: SourceJob[], ctx: IngestContext): Promise<number[]> {
  if (!jobs.length) return [];
  const { cfg, keywords, stats } = ctx;
  const r = ctx.reporter.node(node);
  // Career boards get a row per company, job boards a row per board.
  const subName = (j: SourceJob) => (node === "ats" ? j.company || EXTRA_SOURCE_LABEL[j.source] : node === "boards" ? EXTRA_SOURCE_LABEL[j.source] : null);
  const tally = (j: SourceJob, key: Exclude<keyof NodeCounts, "seen" | "errors">, reason?: string) => {
    r.count("seen");
    r.count(key, 1, reason);
    const sub = subName(j);
    if (sub) {
      r.sub(sub, "seen");
      r.sub(sub, key);
    }
    if (reason) tallyReason(stats, reason);
  };
  const boards = (stats.boards ??= {});
  const ids: number[] = [];
  for (const j of jobs) {
    const b = (boards[j.source] ??= { fetched: 0, matched: 0, inserted: 0, skipped: 0 });
    b.fetched++;
    const drop =
      KEYWORD_CHECKED.has(j.source) && !matchesKeywords(j, keywords) && (CAREER_BOARDS.has(j.source) || !SOFTWARE_TITLE.test(j.title))
        ? "no keyword in title"
        : !withinWindow(j.posted_at, cfg.postedWithin)
          ? "outside posted window"
          : cfg.maxJobAgeDays && j.posted_at && ageDays({ posted_at: j.posted_at, scraped_at: "" }) > cfg.maxJobAgeDays + 1
            ? "too old"
            : null;
    if (drop) {
      stats.dropped++;
      tally(j, "filtered", drop);
      continue;
    }
    b.matched++;
    stats.seen++;
    if (await repo.jobExists(j.source, j.external_id)) {
      stats.known++;
      tally(j, "known");
      continue;
    }
    if (j.company && (await repo.findDuplicate(j.company, j.title, j.posted_at))) {
      stats.duplicates++;
      tally(j, "duplicates");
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
    const id = await repo.insertJob({ ...job, filter_reason: reason, hunt_run_id: ctx.runId, source_node: node });
    if (!id) {
      // Another run inserted it between the check and the insert.
      stats.known++;
      tally(j, "known");
    } else if (reason) {
      stats.filtered++;
      b.skipped++;
      tally(j, "filtered", reason);
    } else {
      stats.inserted++;
      b.inserted++;
      tally(j, "inserted");
      r.job(id);
      ids.push(id);
      if ((FULL_AD_SOURCES as readonly string[]).includes(j.source)) ctx.fullAds?.push({ id, source: j.source, stage: "new", external_id: j.external_id, url: j.url, employment_type: j.employment_type, salary: j.salary, job_function: null, location: j.location, posted_at: j.posted_at });
    }
  }
  return ids;
}
