/**
 * Repair job text already stored before the scrapers were fixed:
 *   - garbled characters from Remote OK ("thatâs" -> "that’s"), any source,
 *   - Remote OK salaries: mark them yearly, and rupiah typed as USD -> IDR,
 *   - web-search results stored as raw JobPosting JSON -> the posting's own fields,
 *   - Threads titles with the next line's label glued on ("… Developer Location"),
 *   - posts titled by their greeting ("hi, tech job seekers!") -> the line that names the job,
 *   - web-search results with the site as the employer -> the employer, place and date of the page,
 *   - ad text stored several times over (nested divs), and character codes escaped twice.
 * Safe to run again: rows already fixed are left alone.
 *
 * Usage: pnpm repair:text [--dry]
 */
import nextEnv from "@next/env";
import { readFlags } from "../lib/cli-flags";
import { closeDb, getDb } from "../lib/db";
import { htmlToText } from "../lib/scraper/linkedin";
import { jobPostingFromText, postHeadline, postTitle } from "../lib/scraper/sources";
import { webJobFields } from "../lib/scraper/web-job";
import { fixDoubleEntities, fixMojibake } from "../lib/text-repair";

nextEnv.loadEnvConfig(process.cwd());

type Row = { id: number; source: string; url: string; title: string; company: string; location: string | null; description_html: string | null; description_text: string | null; salary: string | null; posted_at: string | null };

async function main() {
  const dry = !!readFlags(process.argv.slice(2), { switches: ["--dry"] })["--dry"];
  const db = getDb();
  const tally = { mojibake: 0, remoteokSalary: 0, jsonLd: 0, postTitle: 0, webFields: 0, repeatedText: 0 };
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
  const pay = await db<Row[]>`select id, salary from jobs where source = 'remoteok' and salary ~ '^(USD|IDR) [0-9]' and salary !~ '/(year|hour)$'`;
  for (const r of pay) {
    const top = Math.max(...(r.salary!.match(/[\d,]+/g) ?? []).map((n) => Number(n.replace(/,/g, "")) || 0));
    const salary = `${top >= 3_000_000 ? r.salary!.replace(/^USD/, "IDR") : r.salary} /${top < 500 ? "hour" : "year"}`;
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

  // 4. Titles of posts.
  const posts = await db<Row[]>`select id, source, title, description_text from jobs where source in ('threads', 'linkedinpost')`;
  for (const r of posts) {
    const title = postHeadline(r.source === "threads" ? postTitle(r.title) : r.title, r.description_text ?? "").slice(0, 160);
    if (title !== r.title) {
      tally.postTitle++;
      await save(r.id, { title });
    }
  }

  // 5. Employer, place and date of web-search results. Jobs you already acted on keep what you saw then.
  const web = await db<Row[]>`
    select id, url, title, company, location, description_text, posted_at from jobs
    where source in ('agentreach', 'firecrawl') and stage in ('new', 'shortlisted', 'skipped')`;
  for (const r of web) {
    if (!URL.canParse(r.url)) continue;
    const f = webJobFields(r, new URL(r.url).hostname.replace(/^www\./, ""), r.description_text ?? "");
    const patch: Partial<Row> = {};
    if (f.title !== r.title) patch.title = f.title;
    if (f.company !== r.company) patch.company = f.company;
    if (f.location && (!r.location || /^see post/i.test(r.location))) patch.location = f.location;
    if (f.postedAt && !r.posted_at) patch.posted_at = f.postedAt;
    if (!Object.keys(patch).length) continue;
    tally.webFields++;
    await save(r.id, patch);
  }

  // 6. Text repeated by nested divs, and double-escaped codes: read it again from the stored HTML.
  const nested = await db<Row[]>`
    select id, description_html, description_text from jobs
    where description_html ~* '<div[^>]*>.*<div|&amp;#(\\d+|x[0-9a-f]+);' and source not in ('jobstreet', 'glints')`;
  for (const r of nested) {
    const html = fixDoubleEntities(r.description_html!);
    const text = htmlToText(html);
    // Only a clear case: the stored text is much longer than its own HTML says, or the codes were visible.
    if (!text || (html === r.description_html && (r.description_text ?? "").length < text.length * 1.5)) continue;
    tally.repeatedText++;
    await save(r.id, { description_html: html, description_text: text });
  }

  console.log(`${dry ? "Would repair" : "Repaired"}: ${JSON.stringify(tally)}`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
