import type { ConfigKey, ConfigOf } from "./config";
import { currentOwnerId } from "./auth";
import { getDb } from "./db";

/**
 * One TrackJob can serve several accounts, but the computer it runs on belongs to one of them: TRACKJOB_OWNER_ID, or the
 * first account when that is empty or gone. Only that account may name programs to start and folders to read, sync the
 * CV file from .env.local, use the API key from .env.local, and reach the Chrome of this computer. For anybody else each
 * of these would be a way into a computer that is not theirs.
 */
let known: { id: string; at: number } | null = null;

export async function ownsThisComputer(ownerId: string): Promise<boolean> {
  if (!known || Date.now() - known.at > 60_000) {
    const named = process.env.TRACKJOB_OWNER_ID?.trim() ?? "";
    const [first] = await getDb()<{ id: string }[]>`select id from auth.users order by (id::text = ${named}) desc, created_at limit 1`;
    if (!first) return false;
    known = { id: first.id, at: Date.now() };
  }
  return known.id === ownerId;
}

/**
 * For the code that does the work, whichever way a request came in: a page, a route, or a row in `tasks`. The entrances
 * ask `ownsThisComputer` too, only to answer sooner.
 */
export async function requireThisComputer(): Promise<void> {
  if (!(await ownsThisComputer(await currentOwnerId()))) throw new Error(NOT_YOURS);
}
export const NOT_YOURS = "Ini cuma bisa dipakai pemilik komputer yang jalanin TrackJob.";

/** The settings that name a program or a folder on this computer. */
const PLACES: Partial<Record<ConfigKey, string[]>> = {
  llm: ["cliPath", "codexCliPath", "antigravityCliPath"],
  tailoring: ["portfolioDir"],
  search: ["extraSources.firecrawl.cliPath", "extraSources.agentReach.cliPath"],
};

type Tree = Record<string, unknown>;
const parentOf = (root: unknown, path: string) => path.split(".").slice(0, -1).reduce((at, name) => at[name] as Tree, root as Tree);
const last = (path: string) => path.split(".").at(-1)!;

/** The config with the standard programs and no folder, and whether that changed anything. */
export function withoutPlaces<K extends ConfigKey>(key: K, config: ConfigOf<K>, standard: ConfigOf<K>): { config: ConfigOf<K>; changed: boolean } {
  const copy = structuredClone(config);
  let changed = false;
  for (const path of PLACES[key] ?? []) {
    const value = parentOf(standard, path)[last(path)];
    if (parentOf(copy, path)[last(path)] === value) continue;
    parentOf(copy, path)[last(path)] = value;
    changed = true;
  }
  return { config: copy, changed };
}
