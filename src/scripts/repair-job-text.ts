/**
 * Repair job text already stored before the scrapers were fixed:
 *   - garbled characters from Remote OK ("thatâs" -> "that’s"), any source,
 *   - Remote OK salaries: mark them yearly, and rupiah typed as USD -> IDR,
 *   - web-search results stored as raw JobPosting JSON -> the posting's own fields,
 *   - Threads titles with the next line's label glued on ("… Developer Location").
 * Safe to run again: rows already fixed are left alone.
 *
 * Usage: pnpm repair:text [--dry]
 */
import nextEnv from "@next/env";
import { closeDb, getDb } from "../lib/db";
import { htmlToText } from "../lib/scraper/linkedin";
import { jobPostingFromText, postTitle } from "../lib/scraper/sources";
import { fixMojibake } from "../lib/text-repair";

nextEnv.loadEnvConfig(process.cwd());

type Row = { id: number; source: string; title: string; company: string; location: string | null; description_html: string | null; description_text: string | null; salary: string | null; posted_at: string | null };

async function main() {
  const dry = process.argv.includes("--dry");
  const db = getDb();
  const tally = { mojibake: 0, remoteokSalary: 0, jsonLd: 0, threadsTitle: 0 };
  const save = async (id: number, patch: Partial<Row>) => {
    if (dry || !Object.keys(patch).length) return;
    await db`update jobs set ${db(patch as Record<string, unknown>)} where id = ${id}`;
  };

  // 1. Garbled characters.
  const broken = await db<Row[]>`
    select id, source, title, company, location, description_html, description_text, salary, posted_at from jobs
    where concat_ws(' ', title, company, location, description_html, description_text, salary) ~ '[Â-ô][\u0080-¿]'`;
  for (const r of broken) {
    const patch: Partial<Row> = {};
    for (const k of ["title", "company", "location", "description_html", "description_text", "salary"] as const) {
      const fixed = fixMojibake(r[k]);
      if (fixed !== r[k]) (patch as Record<string, unknown>)[k] = fixed;
    }
    if (Object.keys(patch).length) {
      tally.mojibake++;
      await save(r.id, patch);
    }
  }

  // 2. Remote OK salaries come from yearly fields.
  const pay = await db<Row[]>`select id, salary from jobs where source = 'remoteok' and salary ~ '^(USD|IDR) [0-9]' and salary not like '%/year'`;
  for (const r of pay) {
    const top = Math.max(...(r.salary!.match(/[\d,]+/g) ?? []).map((n) => Number(n.replace(/,/g, "")) || 0));
    const salary = `${top >= 3_000_000 ? r.salary!.replace(/^USD/, "IDR") : r.salary} /year`;
    tally.remoteokSalary++;
    await save(r.id, { salary });
  }

  // 3. Raw JobPosting JSON from web search.
  const json = await db<Row[]>`
    select id, source, title, company, location, description_html, description_text, salary, posted_at from jobs
    where source in ('agentreach', 'firecrawl') and description_text ~ '"@type"\\s*:\\s*"JobPosting"'`;
  for (const r of json) {
    const jp = jobPostingFromText(r.description_text ?? "");
    if (!jp || !jp.html) continue;
    tally.jsonLd++;
    await save(r.id, {
      title: (jp.title || r.title).slice(0, 140),
      company: (jp.company || r.company).slice(0, 120),
      location: jp.location || r.location,
      description_html: jp.html,
      description_text: htmlToText(jp.html).slice(0, 6000),
      posted_at: jp.postedAt ?? r.posted_at,
    });
  }

  // 4. Threads titles.
  const posts = await db<Row[]>`select id, title from jobs where source = 'threads'`;
  for (const r of posts) {
    const title = postTitle(r.title);
    if (title !== r.title) {
      tally.threadsTitle++;
      await save(r.id, { title });
    }
  }

  console.log(`${dry ? "Would repair" : "Repaired"}: ${JSON.stringify(tally)}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
