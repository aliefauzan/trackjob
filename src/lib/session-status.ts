import fs from "node:fs";
import path from "node:path";
import { DATA_DIR } from "./db";

/**
 * Sign-in status of the scraper's own browser profile (Threads, LinkedIn), kept in
 * a small file so the app can show it without opening the browser profile.
 */

export type SessionSiteName = "threads" | "linkedin";
export interface SessionStatus {
  /** When `pnpm signin <site>` last saw you signed in. */
  signedInAt?: string;
  /** When a scrape last needed this login and did not have it. Cleared by a sign-in. */
  neededAt?: string;
}
type StatusFile = Partial<Record<SessionSiteName, SessionStatus>>;

const statusFile = () => path.join(DATA_DIR, "session-status.json");

/** Read from a small file, so the app never has to open the browser profile to show it. */
export function readSessionStatus(): StatusFile {
  try {
    return (JSON.parse(fs.readFileSync(statusFile(), "utf8")) as StatusFile | null) ?? {};
  } catch {
    return {};
  }
}

export function noteSession(site: SessionSiteName, event: "signed_in" | "needed" | "signed_out"): void {
  const all = readSessionStatus();
  const now = new Date().toISOString();
  if (event === "signed_in") all[site] = { signedInAt: now };
  else if (event === "needed") all[site] = { neededAt: now };
  else delete all[site];
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(statusFile(), JSON.stringify(all, null, 2));
  } catch {
    // The status file is a convenience for the UI: a read-only data folder must not fail a scrape.
  }
}

/** Sites a scrape needed a login for and still does. */
export function loginsNeeded(): SessionSiteName[] {
  const all = readSessionStatus();
  return (Object.keys(all) as SessionSiteName[]).filter((s) => all[s]?.neededAt && !all[s]?.signedInAt);
}

