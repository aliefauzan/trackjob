/**
 * `pnpm scrape` flags, shared by the scrape script, the hunt runner and the worker's
 * one-source runs. Flags only change one run; saved settings stay as they are.
 */
import type { SearchConfig } from "../config";
import type { ScrapeOverrides } from "../pipeline";
import { getConfig } from "../settings";

export type ParsedScrapeArgs = ScrapeOverrides & { extra?: { threads: boolean; gigs: boolean; keywords: string[]; only: string[] } };

const WINDOWS = ["day", "week", "month", "any"] as const;

const ONLY = ["threads", "web", "glints", "jobstreet", "kalibrr", "remote", "gigs", "ats", "boards"] as const;

export function parseArgs(argv: string[]): ParsedScrapeArgs {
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
    if (flag === "--") continue; // pnpm passes it on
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

/** Parses scrape flags into overrides, merging the saved extra-source settings. Call inside `runAsOwner`. */
export async function resolveScrapeOverrides(argv: string[]): Promise<ScrapeOverrides> {
  const { extra, ...overrides } = parseArgs(argv);
  if (extra) {
    // Needs the saved extra-source settings, so merge them in (the caller runs this as the owner).
    const saved = await getConfig("search");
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
  return overrides;
}
