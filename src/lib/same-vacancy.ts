import { JOB_BOARD } from "./quick-fit";
import { roleKey } from "./role-key";
import type { JobRow } from "./types";

/** The waiting copies that the lists show again once this job is skipped. One you already worked on goes first, whatever its source. */
export function copiesOf(job: VacancyRow, worked: boolean, waiting: VacancyRow[], min: number): number[] {
  const rows = [...waiting.filter((r) => r.id !== job.id), worked ? { ...job, starred: 1 } : job];
  return [...twins(rows, min).values()].filter((t) => t.shownId === job.id).map((t) => t.id);
}

/** What is needed to see that two rows are one vacancy, without loading the ads themselves. */
export type VacancyRow = Pick<JobRow, "id" | "source" | "title" | "company" | "location" | "score" | "starred"> & { text_length: number };

/** Web search and social posts repeat an ad that stands somewhere else. */
const RELISTING = new Set(["agentreach", "web", "firecrawl", "duet", "threads", "linkedinpost", "glassdoor"]);
/** Boards where you apply on the ad itself come first, then LinkedIn, then pages that only repeat the ad. */
const sourceRank = (source: string) => (RELISTING.has(source) ? 2 : source === "linkedin" ? 1 : 0);

/** "Private Advertiser" is many employers. */
const NO_NAME = /\b(private advertiser|pengiklan anonim|confidential|undisclosed)\b/i;
/** Words of an address that do not say which city it is. */
const VAGUE = /^(indonesia|id|idn|see|posting|post|remote|hybrid|on|site|onsite|wfo|wfh|kota|kab|kabupaten|kecamatan|city|regency|area|metropolitan|special|region|daerah|istimewa|province|provinsi|raya|dki|di|greater|north|south|east|west|central|utara|selatan|timur|barat|tengah|pusat|java|jawa|banten|jabodetabek|worldwide|anywhere|asia|apac)$/;
const cityWords = (location: string | null) => (location ?? "").toLowerCase().split(/[^\p{L}]+/u).filter((w) => w && !VAGUE.test(w));
/** The same city, or at least one of the two does not say which city. */
function samePlace(a: string | null, b: string | null): boolean {
  const [x, y] = [cityWords(a), cityWords(b)];
  return !x.length || !y.length || x.some((w) => y.includes(w));
}

/** The copy that the lists leave out, and the job they show instead. */
export type Twin = { id: number; source: string; shownId: number };

/**
 * The same vacancy found on two sites, by the id of the hidden copy. Nothing is stored or
 * removed. Two ads on one board stay two jobs: an employer posts them apart on purpose (two teams, two contracts).
 */
export function twins(rows: VacancyRow[], min: number): Map<number, Twin> {
  const groups = new Map<string, VacancyRow[]>();
  for (const r of rows) {
    const key = roleKey(r);
    if (key.startsWith("|") || key.endsWith("|") || JOB_BOARD.test(r.company) || NO_NAME.test(r.company)) continue;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  // Starred, then a match, then rated: the better source must never push a match off the list.
  const order = (a: VacancyRow, b: VacancyRow) =>
    b.starred - a.starred ||
    Number((b.score ?? 0) >= min) - Number((a.score ?? 0) >= min) ||
    Number(b.score != null) - Number(a.score != null) ||
    Number(b.text_length >= 300) - Number(a.text_length >= 300) ||
    sourceRank(a.source) - sourceRank(b.source) ||
    (b.score ?? 0) - (a.score ?? 0) ||
    a.id - b.id;
  const hidden = new Map<number, Twin>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const shown: VacancyRow[] = [];
    for (const r of group.sort(order)) {
      const twin = shown.find((s) => (s.source !== r.source || RELISTING.has(r.source)) && samePlace(s.location, r.location));
      if (twin && !r.starred) hidden.set(r.id, { id: r.id, source: r.source, shownId: twin.id });
      else shown.push(r);
    }
  }
  return hidden;
}
