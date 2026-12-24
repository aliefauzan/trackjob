/**
 * Import job rows that Claude Duet (cloud) wrote to the "Duet Job Inbox" Google Sheet.
 * The sheet is read through a connector and saved as JSON first; this script never talks to Google.
 *
 * Usage: tsx src/scripts/import-sheet-jobs.ts <rows.json> [--no-score]
 * Each row: { row, found_at, source, title, company, location, remote_or_abroad, url, posted, salary, description, why_fit }
 * `row` is the sheet row number, echoed back so the caller can write the status into the sheet.
 *
 * Known boards keep their own source/external_id (LinkedIn job id, JobStreet id, Glints uuid, Kalibrr id,
 * Threads shortcode), so a row the scraper already found counts as a duplicate, and enrich/refilter still
 * work on it. Anything else is stored as source "duet". Prints one JSON line per row, then a summary.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import nextEnv from "@next/env";
import { runAsOwner } from "../lib/auth";
import { errorText, readFlags } from "../lib/cli-flags";
import { closeDb, getDb } from "../lib/db";
import { filterReason } from "../lib/filters";
import * as repo from "../lib/repo";
import { getConfig } from "../lib/settings";

nextEnv.loadEnvConfig(process.cwd());

interface SheetRow {
  row: number; found_at?: string; source?: string; title: string; company: string; location?: string;
  remote_or_abroad?: string; url: string; posted?: string; salary?: string; description?: string; why_fit?: string;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const TRACKING = /^(utm_.*|trk|trackingid|ref|refid|referrer|fbclid|gclid|gad_.*|msclkid|igsh|si|src|source|gh_src|lever-source.*|lever-origin|from|campaign|share.*)$/i;

/** Source and external id for a job URL, matching what the scrapers store. */
export function identify(rawUrl: string): { source: string; external_id: string; url: string } {
  const url = rawUrl.trim();
  let u: URL;
  try { u = new URL(url); } catch { return { source: "duet", external_id: `duet:${hash(url)}`, url }; }
  const host = u.hostname.replace(/^www\./, "");
  const path = u.pathname;
  let m: RegExpMatchArray | null;
  if (host.endsWith("linkedin.com")) {
    const id = u.searchParams.get("currentJobId") || (path.match(/\/jobs\/view\/(?:[^/]*-)?(\d{6,})/) || [])[1];
    if (id) return { source: "linkedin", external_id: id, url: `https://www.linkedin.com/jobs/view/${id}/` };
  }
  if (host.endsWith("jobstreet.com") || host.endsWith("jobstreet.co.id")) {
    const id = u.searchParams.get("jobId") || (path.match(/\/job\/(\d+)/) || [])[1];
    if (id) return { source: "jobstreet", external_id: id, url: `https://id.jobstreet.com/job/${id}` };
  }
  if (host.endsWith("glints.com") && (m = path.match(/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)))
    return { source: "glints", external_id: m[1].toLowerCase(), url: `${u.origin}${path}` };
  if (host.endsWith("kalibrr.com") && (m = path.match(/\/jobs\/(\d+)/)))
    return { source: "kalibrr", external_id: m[1], url: `${u.origin}${path}` };
  if ((host.endsWith("threads.com") || host.endsWith("threads.net")) && (m = path.match(/\/post\/([\w-]+)/)))
    return { source: "threads", external_id: m[1], url: `https://www.threads.com${path}` };
  // "viewjob?jk=1" and "careers?gh_jid=2": the job is in the query. Only what counts visitors goes.
  for (const key of [...u.searchParams.keys()]) if (TRACKING.test(key)) u.searchParams.delete(key);
  const query = u.searchParams.toString();
  const clean = `${`${u.origin}${path}`.replace(/\/$/, "")}${query ? `?${query}` : ""}`;
  return { source: "duet", external_id: `duet:${hash(clean)}`, url: clean };
}

function hash(s: string) { return crypto.createHash("sha1").update(s).digest("hex").slice(0, 16); }

/** The stored job with this link. The query counts, because it can name the job ("careers?gh_jid=2"); tracking in it does not. */
export async function findByUrl(ownerId: string, url: string): Promise<{ id: number; stage: string } | undefined> {
  const at = url.split("?")[0].replace(/\/$/, "");
  const rows = await getDb()<{ id: number; stage: string; url: string }[]>`
    select id, stage, url from jobs where owner_id = ${ownerId} and rtrim(split_part(split_part(url, '#', 1), '?', 1), '/') = ${at} order by id`;
  return rows.find((r) => identify(r.url).url === url);
}

/** "2026-12-14", "3 days ago", "2 hari lalu", "1 jam yang lalu" → ISO, or null. */
export function postedToIso(posted: string | undefined, now = new Date()): string | null {
  if (!posted) return null;
  const p = posted.trim().toLowerCase();
  const d = Date.parse(p);
  if (!Number.isNaN(d) && /\d{4}/.test(p)) return new Date(d).toISOString();
  const m = p.match(/(\d+)\s*\+?\s*(minute|mins?\b|menit|hour|jam|day|hari|week|minggu|month|bulan)/);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2];
    const ms = /^min(ute|s)?$|menit/.test(unit) ? 6e4 : /hour|jam/.test(unit) ? 36e5 : /day|hari/.test(unit) ? 864e5 : /week|minggu/.test(unit) ? 6048e5 : 2592e6;
    return new Date(now.getTime() - n * ms).toISOString();
  }
  if (/today|hari ini|just|baru/.test(p)) return now.toISOString();
  if (/yesterday|kemarin/.test(p)) return new Date(now.getTime() - 864e5).toISOString();
  return null;
}

async function main() {
  const [file, ...rest] = process.argv.slice(2);
  const noScore = !!readFlags(rest, { switches: ["--no-score"] })["--no-score"];
  if (!file) throw new Error("Usage: import-sheet-jobs.ts <rows.json> [--no-score]");
  const rows = JSON.parse(fs.readFileSync(file, "utf8")) as SheetRow[];
  const db = getDb();
  const [owner] = await db<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Sign in once first.");
  const stats = { rows: rows.length, imported: 0, dup: 0, filtered: 0, error: 0 };
  const newIds: number[] = [];
  await runAsOwner(owner.id, async () => {
    const cfg = await getConfig("search");
    for (const r of rows) {
      const out = (status: string, trackjob_id: number | null, note: string) => console.log(JSON.stringify({ row: r.row, status, trackjob_id, note }));
      try {
        if (!r.url || !r.title) { stats.error++; out("error", null, "missing url or title"); continue; }
        const id = identify(r.url);
        const [byId] = await db<{ id: number; stage: string }[]>`select id, stage from jobs where owner_id = ${owner.id} and source = ${id.source} and external_id = ${id.external_id}`;
        const byUrl = byId ?? (await findByUrl(owner.id, id.url));
        const byName = byUrl ?? (r.company ? await repo.findDuplicate(r.company, r.title, postedToIso(r.posted)) : undefined);
        if (byName) { stats.dup++; out("dup", byName.id, `already in TrackJob (${byName.stage})`); continue; }
        const where = [r.location, r.remote_or_abroad].filter(Boolean).join(" · ");
        const desc = r.description?.trim() || "";
        const job = {
          source: id.source,
          external_id: id.external_id,
          url: id.url,
          apply_type: "external" as const,
          title: r.title.trim(),
          company: r.company?.trim() || "Unknown",
          company_url: null,
          company_logo: null,
          location: where || null,
          employment_type: null,
          seniority: null,
          industries: null,
          job_function: null,
          description_html: desc ? `<p>${esc(desc).replace(/\n/g, "<br>")}</p>` : null,
          description_text: desc || null,
          posted_at: postedToIso(r.posted),
          applicants: null,
          salary: r.salary || null,
          search_query: `Claude Duet${r.source ? `: ${r.source}` : ""}${r.why_fit ? ` · ${r.why_fit}` : ""}`.slice(0, 500),
        };
        const reason = filterReason(job, cfg);
        const newId = await repo.insertJob({ ...job, filter_reason: reason });
        if (!newId) { stats.dup++; out("dup", null, "insert conflict"); continue; }
        if (reason) { stats.filtered++; out("filtered", newId, reason); continue; }
        stats.imported++;
        newIds.push(newId);
        out("imported", newId, "");
      } catch (e) {
        stats.error++;
        out("error", null, String(e instanceof Error ? e.message : e).slice(0, 200));
      }
    }
  });
  console.log(`IMPORTED_IDS ${newIds.join(",")}`);
  console.log(`Done: ${JSON.stringify(stats)}`);
  if (noScore || !newIds.length) return;
  const { scoreJobs } = await import("../lib/pipeline");
  const res = await runAsOwner(owner.id, () => scoreJobs(() => {}, newIds));
  console.log(`Rated ${res.scored}, failed ${res.failed}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((e) => { console.error(errorText(e)); process.exitCode = 1; })
    .finally(() => closeDb());
}
