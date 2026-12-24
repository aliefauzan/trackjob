import type { SearchConfig } from "@/lib/config";
import type { NodeId, RunKind } from "./types";

export interface NodeDef {
  id: NodeId;
  label: string;
  column: 0 | 1 | 2 | 3 | 4 | 5;
  on: boolean;
  onNote?: string;
  runnable: boolean;
  paid: boolean;
  settingsHref: string | null;
}

const LABEL: Record<NodeId, string> = {
  start: "Start",
  linkedin_guest: "LinkedIn",
  linkedin_login: "LinkedIn (your login)",
  remote: "Remote boards",
  kalibrr: "Kalibrr",
  jobstreet: "JobStreet",
  glints: "Glints",
  web: "Web search",
  threads: "Threads",
  threads_login: "Threads (your login)",
  ats: "Career boards",
  boards: "Job boards",
  gigs: "Hiring posts",
  firecrawl: "Firecrawl",
  refilter: "Re-check",
  enrich: "Fill descriptions",
  rate: "Rate with AI",
  shortlist: "Shortlist",
  expire: "Expire stale",
  tailor_notify: "Auto-tailor + notify",
};

/** Sources in pipeline run order. */
const SOURCES: NodeId[] = [
  "linkedin_guest", "linkedin_login", "remote", "kalibrr", "jobstreet", "glints", "firecrawl", "web",
  "threads", "threads_login", "ats", "boards", "gigs",
];

/** Source nodes with no Run button of their own. */
const NO_RUN = new Set<NodeId>(["linkedin_login", "threads_login", "firecrawl"]);

function sourceOn(id: NodeId, cfg: SearchConfig): boolean {
  const x = cfg.extraSources;
  switch (id) {
    case "linkedin_guest": return cfg.queries.some((q) => q.enabled);
    case "linkedin_login": return x.sessionFallback.linkedin;
    case "remote": return cfg.remoteBoards.enabled;
    case "kalibrr": return x.kalibrr;
    case "jobstreet": return x.jobstreet;
    case "glints": return x.glintsBrowser;
    case "firecrawl": return x.firecrawl.glints || x.firecrawl.threads || x.firecrawl.webQueries.length > 0;
    case "web": return x.agentReach.enabled && x.agentReach.web;
    case "threads": return x.agentReach.enabled && x.agentReach.threads;
    case "threads_login": return x.sessionFallback.threads;
    case "ats": return x.ats.enabled;
    case "boards": return Object.values(x.boards).some(Boolean);
    case "gigs": return x.gigs;
    default: return true;
  }
}

/** False when no source has a word to search for: a search would end with nothing, or never start. */
export function hasKeywords(cfg: SearchConfig): boolean {
  const { keywords, agentReach, firecrawl } = cfg.extraSources;
  return [...cfg.queries.filter((q) => q.enabled).map((q) => q.keywords), ...keywords, ...cfg.remoteBoards.keywords, ...agentReach.queries, ...firecrawl.webQueries].some((k) => k.trim());
}

/** The nodes the graph draws for a run of `kind` (null = no run yet: draw the hunt). */
export function graphNodes(cfg: SearchConfig, kind: RunKind | null): NodeDef[] {
  const pipeline = kind === "pipeline";
  const node = (id: NodeId, column: NodeDef["column"], over: Partial<NodeDef> = {}): NodeDef => ({
    id, label: LABEL[id], column, on: true, runnable: false, paid: false, settingsHref: null, ...over,
  });

  const out: NodeDef[] = [];
  if (pipeline) out.push(node("expire", 0));
  out.push(node("start", 0));

  for (const id of SOURCES) {
    let on = sourceOn(id, cfg);
    let onNote: string | undefined;
    // A hunt, and a run of Threads alone, turn Threads on even when Settings has it off.
    if (id === "threads" && !on && (kind === "hunt" || kind === "source" || kind === null)) {
      on = true;
      onNote = "on for hunts";
    }
    if (id === "firecrawl" && !on) continue;
    out.push(node(id, 1, { on, onNote, runnable: on && !NO_RUN.has(id), paid: id === "firecrawl", settingsHref: "/settings" }));
  }

  out.push(node("refilter", 2, { runnable: true }), node("enrich", 3, { runnable: true }), node("rate", 4, { runnable: true }), node("shortlist", 5));
  if (pipeline) out.push(node("tailor_notify", 5));
  return out;
}
