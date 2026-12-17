/**
 * Run "Search now" from the terminal, without the web app or worker:
 * every enabled source in Settings → Job sources, same filters and dedupe.
 *
 * Usage:
 *   pnpm scrape                          every enabled source, saved settings
 *   pnpm scrape --linkedin               LinkedIn only
 *   pnpm scrape --no-linkedin            every other source, not LinkedIn
 *   pnpm scrape --threads                also search Threads posts (free web search, no login)
 *   pnpm scrape --kw "Golang,iOS"        keywords for the other sources (replaces the saved ones)
 *   pnpm scrape --only threads,glints    only these of the other sources
 *                                        (threads, web, glints, jobstreet, kalibrr, remote, gigs,
 *                                        ats = company career boards, boards = Dealls, Tech in Asia,
 *                                        Karirhub, MyCareersFuture)
 *   pnpm scrape --gigs                   also founders' hiring posts (LinkedIn posts, Reddit, n8n forum)
 *   pnpm scrape --within day             posted in the last day|week|month|any (LinkedIn f_TPR)
 *   pnpm scrape --within 6h              posted in the last N hours (LinkedIn only; 1h, 6h, 24h…)
 *   pnpm scrape --pages 4                pages per LinkedIn query (10 jobs each)
 *   pnpm scrape --q "Golang@Indonesia"   search these instead of the saved queries
 *                                        (repeatable; add "@remote" for remote only,
 *                                        e.g. "Backend Engineer@Worldwide@remote")
 * Flags only change this run; saved settings stay as they are.
 */
import { pathToFileURL } from "node:url";
import nextEnv from "@next/env";
import { runAsOwner } from "../lib/auth";
import type { SearchConfig } from "../lib/config";
import { closeDb, getDb } from "../lib/db";
import { scrape, type ScrapeOverrides } from "../lib/pipeline";

nextEnv.loadEnvConfig(process.cwd());

const WINDOWS = ["day", "week", "month", "any"] as const;

const ONLY = ["threads", "web", "glints", "jobstreet", "kalibrr", "remote", "gigs", "ats", "boards"] as const;

export function parseArgs(argv: string[]): ScrapeOverrides & { extra?: { threads: boolean; gigs: boolean; keywords: string[]; only: string[] } } {
  const search: Partial<SearchConfig> = {};
  const queries: SearchConfig["queries"] = [];
  let linkedinOnly = false;
  let skipLinkedin = false;
  let threads = false;
  let kw: string[] = [];
  let only: string[] = [];
  let gigs = false;
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${flag} needs a value`);
      return v;
    };
    if (flag === "--linkedin") linkedinOnly = true;
    else if (flag === "--no-linkedin") skipLinkedin = true;
    else if (flag === "--threads") threads = true;
    else if (flag === "--gigs") gigs = true;
    else if (flag === "--kw") kw = value().split(",").map((k) => k.trim()).filter(Boolean);
    else if (flag === "--only") {
      only = value().split(",").map((k) => k.trim().toLowerCase()).filter(Boolean);
      const bad = only.filter((o) => !ONLY.includes(o as (typeof ONLY)[number]));
      if (bad.length) throw new Error(`--only takes ${ONLY.join(", ")}; not ${bad.join(", ")}`);
      threads ||= only.includes("threads");
      gigs ||= only.includes("gigs");
    }
    else if (flag === "--within") {
      const w = value();
      const hours = /^(\d+)h$/.exec(w);
      if (hours && Number(hours[1]) > 0) {
        search.postedWithinHours = Number(hours[1]);
        // Other sources only know day/week/month: use the smallest window that covers it.
        search.postedWithin = Number(hours[1]) <= 24 ? "day" : Number(hours[1]) <= 168 ? "week" : "month";
        continue;
      }
      if (!WINDOWS.includes(w as (typeof WINDOWS)[number])) throw new Error(`--within must be one of ${WINDOWS.join(", ")}, or hours like 6h`);
      search.postedWithin = w as SearchConfig["postedWithin"];
    } else if (flag === "--pages") {
      const n = Number(value());
      if (!Number.isInteger(n) || n < 1) throw new Error("--pages must be a whole number, 1 or more");
      search.maxPagesPerQuery = n;
    } else if (flag === "--q") {
      const [keywords, location = "Worldwide", mode] = value().split("@").map((s) => s.trim());
      if (!keywords) throw new Error('--q needs keywords, e.g. "Golang@Indonesia"');
      queries.push({ keywords, location, enabled: true, remoteOnly: mode === "remote" });
    } else throw new Error(`Unknown flag: ${flag}`);
  }
  if (queries.length) search.queries = queries;
  return { linkedinOnly, skipLinkedin: skipLinkedin || only.length > 0, search, ...(threads || gigs || kw.length || only.length ? { extra: { threads, gigs, keywords: kw, only } } : {}) };
}

async function main() {
  const { extra, ...overrides } = parseArgs(process.argv.slice(2));
  const [owner] = await getDb()<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Sign in once first.");
  if (extra) {
    // Needs the saved extra-source settings, so merge them in under the owner.
    const { getConfig } = await import("../lib/settings");
    const saved = await runAsOwner(owner.id, () => getConfig("search"));
    const xs = saved.extraSources;
    overrides.search = {
      ...overrides.search,
      extraSources: { ...xs, ...(extra.keywords.length ? { keywords: extra.keywords } : {}), agentReach: { ...xs.agentReach, enabled: xs.agentReach.enabled || extra.threads, threads: extra.threads || xs.agentReach.threads } },
      remoteBoards: { ...saved.remoteBoards, ...(extra.keywords.length ? { keywords: extra.keywords } : {}) },
    };
    const on = (name: string) => !extra.only.length || extra.only.includes(name);
    const x = overrides.search.extraSources!;
    overrides.search.extraSources = {
      ...x,
      kalibrr: x.kalibrr && on("kalibrr"),
      jobstreet: x.jobstreet && on("jobstreet"),
      glintsBrowser: x.glintsBrowser && on("glints"),
      gigs: (x.gigs || extra.gigs) && on("gigs"),
      ats: { ...x.ats, enabled: x.ats.enabled && on("ats") },
      boards: on("boards") ? x.boards : { dealls: false, techinasia: false, karirhub: false, mycareersfuture: false },
      // Firecrawl costs credits: a run narrowed with --only never uses it.
      firecrawl: extra.only.length ? { ...x.firecrawl, glints: false, threads: false, webQueries: [] } : x.firecrawl,
      agentReach: {
        ...x.agentReach,
        enabled: x.agentReach.enabled && (on("web") || on("threads")),
        threads: x.agentReach.threads && on("threads"),
        web: x.agentReach.web && on("web"),
      },
    };
    overrides.search.remoteBoards = { ...overrides.search.remoteBoards!, enabled: overrides.search.remoteBoards!.enabled && on("remote") };
  }
  const stats = await runAsOwner(owner.id, () => scrape((m) => console.log(`${new Date().toTimeString().slice(0, 8)} ${m}`), overrides));
  console.log(`Done: ${JSON.stringify(stats)}`);
}

// Run only when started as a script, not when a test imports parseArgs.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
