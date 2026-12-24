import { ATS_KINDS, type RemoteBoard, type SearchConfig } from "@/lib/config";
import type { QueryStat } from "@/lib/repo";

/** Pure edits of the search settings, so a switch on the page always means the same thing in the saved config. */

type Query = SearchConfig["queries"][number];
type Company = SearchConfig["extraSources"]["ats"]["companies"][number];

/** Same key the scraper writes to jobs.search_query. */
export const queryKey = (q: Query) => `${q.keywords} @ ${q.location}${q.remoteOnly ? " (remote)" : ""}`;

/** Enough jobs were rated, and none of them came close. */
export const isWeakQuery = (s: Pick<QueryStat, "scored" | "good" | "avgScore">) => s.scored >= 8 && s.good === 0 && (s.avgScore ?? 0) < 35;

const PLACE: Record<string, string> = { worldwide: "Seluruh dunia", singapore: "Singapura", japan: "Jepang", "south korea": "Korea Selatan", netherlands: "Belanda", germany: "Jerman", "united states": "Amerika Serikat", "united kingdom": "Inggris" };
/** "Seluruh dunia, remote". The saved value stays as LinkedIn needs it. */
export const placeLabel = (q: Pick<Query, "location" | "remoteOnly">) => `${PLACE[q.location.trim().toLowerCase()] ?? (q.location || "Di mana aja")}${q.remoteOnly ? ", remote" : ""}`;

export const extra = (c: SearchConfig, patch: Partial<SearchConfig["extraSources"]>): SearchConfig => ({ ...c, extraSources: { ...c.extraSources, ...patch } });

export const remoteBoardOn = (c: SearchConfig, b: RemoteBoard) => c.remoteBoards.enabled && c.remoteBoards.sources.includes(b);
/** The remote boards share one master switch: it follows "at least one board is on". */
export function setRemoteBoard(c: SearchConfig, b: RemoteBoard, on: boolean): SearchConfig {
  const was = c.remoteBoards.enabled ? c.remoteBoards.sources : [];
  const sources = on ? [...was.filter((x) => x !== b), b] : was.filter((x) => x !== b);
  return { ...c, remoteBoards: { ...c.remoteBoards, sources, enabled: sources.length > 0 } };
}

type WebPart = "web" | "threads";
export const webOn = (c: SearchConfig, part: WebPart) => c.extraSources.agentReach.enabled && c.extraSources.agentReach[part];
/** Web search and Threads share one master switch too. Switching one on never drags the other along. */
export function setWeb(c: SearchConfig, part: WebPart, on: boolean): SearchConfig {
  const next = { web: webOn(c, "web"), threads: webOn(c, "threads"), [part]: on };
  return extra(c, { agentReach: { ...c.extraSources.agentReach, ...next, enabled: next.web || next.threads } });
}

/** True when a run can spend Firecrawl credits. */
export const firecrawlOn = (c: SearchConfig) => {
  const f = c.extraSources.firecrawl;
  return f.glints || f.threads || f.webQueries.length > 0;
};

const HOSTS: [RegExp, Company["ats"]][] = [
  [/(^|\.)greenhouse\.io$/i, "greenhouse"],
  [/(^|\.)lever\.co$/i, "lever"],
  [/(^|\.)ashbyhq\.com$/i, "ashby"],
];

/** A careers URL or a bare board name → which board it is. A known URL decides the kind itself. */
export function parseBoard(input: string, kind: Company["ats"]): { ats: Company["ats"]; slug: string } | null {
  const text = input.trim();
  if (!text) return null;
  const url = /^(?:https?:\/\/)?([a-z0-9.-]+\.[a-z]{2,})\/([^/?#\s]+)/i.exec(text);
  if (url) {
    const ats = HOSTS.find(([re]) => re.test(url[1]))?.[1];
    return ats ? { ats, slug: url[2] } : null;
  }
  return /^[\w.-]+$/.test(text) && ATS_KINDS.includes(kind) ? { ats: kind, slug: text } : null;
}

/** What is still wrong before the search settings can be saved, or null. */
export function searchProblem(c: SearchConfig): string | null {
  const i = c.queries.findIndex((q) => !q.keywords.trim());
  return i >= 0 ? `Kata kunci nomor ${i + 1} masih kosong` : null;
}
