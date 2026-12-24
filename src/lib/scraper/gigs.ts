/**
 * Hiring posts from founders and clients, not job boards: "Looking for an AI
 * automation developer, comment or message me with your experience, a demo
 * and your rate". Free, no login:
 * - LinkedIn posts and Reddit [Hiring] posts, found through Exa web search,
 * - the n8n community forum's job board (Discourse public JSON).
 * These are mostly freelance or contract work. Answering well means doing what
 * the post asks, so the post text is kept whole as the description.
 */
import type { SearchConfig } from "../config";
import { escapeHtml, exaSearch, postHeadline, type ExaResult, type SourceJob } from "./sources";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const N8N = "https://community.n8n.io";
/** The n8n forum's "Jobs" category. */
const N8N_JOBS_CATEGORY = 13;

const WINDOW_DAYS: Record<SearchConfig["postedWithin"], number> = { day: 1, week: 7, month: 31, any: Infinity };
const HIRING = /\b(hiring|lowongan|dicari|butuh|looking for|looking to hire|we need|i need|seeking|wanted|job|vacancy|open role|paid pilot|freelance|contract)\b/i;
/** Offers of work, not people offering themselves. */
const OFFERING = /\[(for hire|available|offer)\]|^for hire\b|\bi will build\b|\bavailable for (work|hire)\b/i;
const TECH = /developer|engineer|programmer|automation|n8n|backend|back-end|full-?stack|devops|cloud|\bai\b|agent|llm|python|golang|\bgo\b|node|ios|swift|api/i;

export function gigQueries(keywords: string[], now: Date = new Date()): string[] {
  const month = now.toLocaleString("en-US", { month: "long" });
  const year = now.getFullYear();
  return keywords.flatMap((k) => [
    `site:linkedin.com/posts hiring ${k} freelance contract ${month} ${year}`,
    `looking for ${k} comment or message me ${month} ${year}`,
    `site:reddit.com [Hiring] ${k} remote ${month} ${year}`,
    `site:linkedin.com/posts lowongan ${k} Indonesia ${month} ${year}`,
  ]);
}

/** A LinkedIn post or Reddit [Hiring] post from Exa, as a job. Null for anything else. */
export function mapGigResult(r: ExaResult, query: string): SourceJob | null {
  let url: URL;
  try {
    url = new URL(r.url);
  } catch {
    return null;
  }
  const title = r.title.split("\n")[0].trim();
  const text = [title, r.text].filter(Boolean).join("\n");
  if (OFFERING.test(title) || !HIRING.test(text) || !TECH.test(text)) return null;

  let source: SourceJob["source"];
  let externalId: string;
  let company: string;
  let cleanTitle = title;
  if (/(^|\.)linkedin\.com$/.test(url.hostname) && url.pathname.startsWith("/posts/")) {
    // "/posts/jane-doe-1234_hiring-n8n-activity-7519256723…": the activity number is stable.
    const activity = /activity-(\d+)/.exec(url.pathname)?.[1];
    if (!activity) return null;
    source = "linkedinpost";
    externalId = activity;
    // Titles read "Post headline | Role | Remote | Author": the author is the last part.
    const parts = title.replace(/\s*\|\s*LinkedIn\s*$/i, "").split(" | ").map((p) => p.trim());
    const by = parts.length > 1 ? parts.pop()!.replace(/\s*posted on the topic.*$/i, "") : "";
    company = by || url.pathname.split("/")[2].split("_")[0].replace(/-/g, " ");
    cleanTitle = parts.join(" | ");
  } else if (/(^|\.)reddit\.com$/.test(url.hostname)) {
    const m = /^\/r\/([^/]+)\/comments\/([a-z0-9]+)/i.exec(url.pathname);
    if (!m || !/hiring/i.test(title)) return null;
    source = "reddit";
    externalId = m[2];
    company = `r/${m[1]}`;
    cleanTitle = title.replace(/\s*:\s*r\/\w+\s*$/i, "");
  } else return null;

  return {
    source,
    external_id: externalId,
    url: `${url.origin}${url.pathname}`.replace(/\/$/, ""),
    title: postHeadline(cleanTitle, r.text).slice(0, 160) || "Hiring post",
    company,
    company_logo: null,
    location: /remote/i.test(text) ? "Remote (see post)" : "See post",
    employment_type: /freelance|contract|project|pilot|gig/i.test(text) ? "Freelance / contract" : null,
    description_html: `<p>${escapeHtml(text).replace(/\n/g, "<br>")}</p>`,
    description_text: text,
    posted_at: r.published,
    salary: null,
    tags: [],
    query,
  };
}

async function exaGigs(keywords: string[], maxAgeMs: number, progress: (m: string) => void, errors: string[]): Promise<SourceJob[]> {
  const out: SourceJob[] = [];
  for (const q of gigQueries(keywords)) {
    progress(`Hiring posts (Exa) — "${q}"`);
    try {
      for (const r of await exaSearch(q, 15)) {
        const job = mapGigResult(r, `gigs: ${q}`);
        // Exa also returns old posts: keep dated ones inside the window only.
        if (job?.posted_at && Date.now() - new Date(job.posted_at).getTime() <= maxAgeMs) out.push(job);
      }
    } catch (e) {
      errors.push(`hiring posts "${q}": ${(e as Error).message.slice(0, 160)}`);
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return out;
}

type DiscourseTopic = { id: number; slug: string; title: string; created_at: string; category_id: number };

/** "[HIRING] …" topics, not "[For Hire]" or "[Available]" ones. */
export function isN8nHiringTopic(title: string): boolean {
  return /\bhiring\b/i.test(title) && !OFFERING.test(title);
}

async function n8nJobs(maxAgeMs: number, progress: (m: string) => void): Promise<SourceJob[]> {
  progress("n8n community — job board");
  const get = async (path: string) => {
    const res = await fetch(`${N8N}${path}`, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`n8n community HTTP ${res.status}`);
    return res.json();
  };
  const list = (await get(`/c/${N8N_JOBS_CATEGORY}.json?order=created`)) as { topic_list?: { topics?: DiscourseTopic[] } };
  const topics = (list.topic_list?.topics ?? []).filter((t) => isN8nHiringTopic(t.title) && Date.now() - new Date(t.created_at).getTime() <= maxAgeMs);
  const out: SourceJob[] = [];
  for (const t of topics.slice(0, 30)) {
    const topic = (await get(`/t/${t.id}.json`)) as { post_stream?: { posts?: { cooked?: string; name?: string; username?: string }[] } };
    const first = topic.post_stream?.posts?.[0];
    const html = first?.cooked ?? "";
    const text = html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|h\d)>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/\n{3,}/g, "\n\n").trim();
    out.push({
      source: "n8n",
      external_id: String(t.id),
      url: `${N8N}/t/${t.slug}/${t.id}`,
      title: t.title.replace(/^\s*\[hiring\]\s*/i, "").slice(0, 160),
      company: first?.name || (first?.username ? `@${first.username}` : "n8n community"),
      company_logo: null,
      location: /remote/i.test(text + t.title) ? "Remote (see post)" : "See post",
      employment_type: "Freelance / contract",
      description_html: html,
      description_text: text,
      posted_at: new Date(t.created_at).toISOString(),
      salary: null,
      tags: [],
      query: "n8n community job board",
    });
    await new Promise((r) => setTimeout(r, 300));
  }
  return out;
}

/** Every hiring-post source. A failing one is reported in `errors`, not thrown. */
export async function fetchGigs(keywords: string[], window: SearchConfig["postedWithin"], progress: (m: string) => void, errors: string[]): Promise<SourceJob[]> {
  const maxAgeMs = WINDOW_DAYS[window] * 86_400_000;
  const out: SourceJob[] = [];
  try {
    out.push(...(await n8nJobs(maxAgeMs, progress)));
  } catch (e) {
    errors.push(`n8n community: ${(e as Error).message.slice(0, 160)}`);
  }
  out.push(...(await exaGigs(keywords, maxAgeMs, progress, errors)));
  return out;
}
