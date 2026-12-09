/**
 * Import JobStreet search cards scraped in a real browser (when the API returns 403),
 * with the same window check, dedupe and filters as `pnpm scrape`.
 *
 * Usage: tsx src/scripts/import-browser-jobs.ts <cards.json> [--within day|week|month]
 * Each card: { id, title, company, location, salary, teaser, bullets[], ago, wt, q }
 * `ago` is JobStreet's relative date, e.g. "3 hari yang lalu", "1 jam yang lalu", "30+ hari yang lalu".
 */
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import nextEnv from "@next/env";
import { runAsOwner } from "../lib/auth";
import { closeDb, getDb } from "../lib/db";
import { filterReason } from "../lib/filters";
import * as repo from "../lib/repo";
import { withinWindow } from "../lib/scraper/remote";
import { jobStreetAgo } from "../lib/scraper/sources";
import { getConfig } from "../lib/settings";

nextEnv.loadEnvConfig(process.cwd());

interface Card { id: string; title: string; company: string; location: string; salary: string; teaser: string; bullets: string[]; ago: string; wt: string; q: string }

/** JobStreet's relative date ("3 hari yang lalu", "Baru saja", "Kemarin") as an ISO time. */
export const agoToIso = jobStreetAgo;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function main() {
  const [file, ...rest] = process.argv.slice(2);
  if (!file) throw new Error("Usage: import-browser-jobs.ts <cards.json> [--within day|week|month]");
  const at = rest.indexOf("--within");
  const within = (at === -1 ? "week" : rest[at + 1]) as "day" | "week" | "month";
  if (!["day", "week", "month"].includes(within)) throw new Error("--within must be day, week or month");
  const cards = JSON.parse(fs.readFileSync(file, "utf8")) as Card[];
  const [owner] = await getDb()<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Sign in once first.");
  const stats = { cards: cards.length, inWindow: 0, existed: 0, duplicates: 0, filtered: 0, inserted: 0 };
  const insertedTitles: string[] = [];
  await runAsOwner(owner.id, async () => {
    const cfg = await getConfig("search");
    for (const c of cards) {
      const posted_at = agoToIso(c.ago);
      if (!withinWindow(posted_at, within)) continue;
      stats.inWindow++;
      if (await repo.jobExists("jobstreet", c.id)) { stats.existed++; continue; }
      if (c.company && (await repo.findDuplicate(c.company, c.title))) { stats.duplicates++; continue; }
      const remote = /jarak jauh|remote/i.test(c.location);
      const job = {
        source: "jobstreet",
        external_id: c.id,
        url: `https://id.jobstreet.com/job/${c.id}`,
        apply_type: "external" as const,
        title: c.title,
        company: c.company || "JobStreet",
        company_url: null,
        company_logo: null,
        location: remote ? `Remote · ${c.location}` : c.location || "Indonesia",
        employment_type: c.wt || null,
        seniority: null,
        industries: null,
        job_function: null,
        description_html: `${c.teaser ? `<p>${esc(c.teaser)}</p>` : ""}${c.bullets.length ? `<ul>${c.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}`,
        description_text: [c.teaser, ...c.bullets.map((b) => `• ${b}`)].filter(Boolean).join("\n"),
        posted_at,
        applicants: null,
        salary: c.salary || null,
        search_query: `JobStreet: ${c.q}`,
      };
      const reason = filterReason(job, cfg);
      const id = await repo.insertJob({ ...job, filter_reason: reason });
      if (id && reason) stats.filtered++;
      else if (id) { stats.inserted++; insertedTitles.push(`${c.title} — ${c.company} (${c.ago})`); }
    }
  });
  console.log(insertedTitles.map((t) => `+ ${t}`).join("\n"));
  console.log(`Done: ${JSON.stringify(stats)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((e) => { console.error(e); process.exitCode = 1; })
    .finally(() => closeDb());
}
