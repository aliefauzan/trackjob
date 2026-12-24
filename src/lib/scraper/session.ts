import fs from "node:fs";
import path from "node:path";
import type { BrowserContext, Page } from "playwright";
import { currentOwnerId } from "../auth";
import type { SearchConfig } from "../config";
import { BROWSER_PROFILE_DIR } from "../db";
import { noteSession } from "../session-status";
import { OWN_SIGNALS } from "./chrome";
import { htmlToText, type JobCard, type JobDetail } from "./linkedin";
import { isThreadsJobPost, mapThreads, type SourceJob } from "./sources";

/**
 * Fallback for sources that are rate limited or blocked without a login.
 *
 * LinkedIn's guest pages answer HTTP 429 after a few hundred requests, and the
 * free Threads web search runs out of quota. When that happens the scraper
 * searches again in TrackJob's own browser profile (data/browser-profile), signed
 * in as you. You sign in once in a window that `pnpm signin <site>` opens; TrackJob
 * never sees or stores the password, only the session cookie the browser keeps.
 *
 * It only reads: a few search pages per run, with pauses. It never posts, likes,
 * follows, messages or applies. If you are not signed in, it throws
 * LoginNeededError and the scrape prints a "LOGIN_NEEDED <site>" line.
 */

export const SESSION_SITES = {
  threads: { label: "Threads", loginUrl: "https://www.threads.com/login", cookieUrl: "https://www.threads.com", cookie: "sessionid" },
  linkedin: { label: "LinkedIn", loginUrl: "https://www.linkedin.com/login", cookieUrl: "https://www.linkedin.com", cookie: "li_at" },
} as const;
export type SessionSite = keyof typeof SESSION_SITES;

export class LoginNeededError extends Error {
  constructor(public site: SessionSite) {
    super(loginHint(site));
    // Shown in the app: Today banner and Settings → Accounts.
    noteSession(site, "needed");
  }
}

/** One fixed line, so a script or an agent reading the scrape output can act on it. */
export function loginHint(site: SessionSite): string {
  return `LOGIN_NEEDED ${site}: not signed in to ${SESSION_SITES[site].label} in TrackJob's browser. Run "pnpm signin ${site}" and sign in in the window that opens.`;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A pause a person could plausibly make: base ± 40%. */
const pause = (ms: number) => sleep(ms * (0.6 + Math.random() * 0.8));

export async function openSession(opts: { headless: boolean; ownerId?: string }): Promise<BrowserContext> {
  const { chromium } = await import("playwright");
  const profileDir = path.join(BROWSER_PROFILE_DIR, opts.ownerId ?? (await currentOwnerId()));
  fs.mkdirSync(profileDir, { recursive: true });
  const launch = (channel?: string) =>
    chromium.launchPersistentContext(profileDir, { headless: opts.headless, ...(opts.headless ? OWN_SIGNALS : {}), viewport: opts.headless ? { width: 1280, height: 900 } : null, ...(channel ? { channel } : {}), args: opts.headless ? [] : ["--start-maximized"] });
  try {
    // Installed Chrome first: sites trust it more than the bundled Chromium.
    return await launch("chrome").catch(() => launch());
  } catch (e) {
    const msg = (e as Error).message;
    throw new Error(/ProcessSingleton|profile.*in use|SingletonLock/i.test(msg) ? "TrackJob's browser profile is open in another window (apply assistant or a login). Close it and run again." : msg.split("\n")[0]);
  }
}

export async function signedIn(ctx: BrowserContext, site: SessionSite): Promise<boolean> {
  const s = SESSION_SITES[site];
  return (await ctx.cookies(s.cookieUrl)).some((c) => c.name === s.cookie && c.value);
}

// --- Threads -------------------------------------------------------------------

interface ThreadsPost {
  url: string;
  text: string;
}

/** Runs in the page: every post on a Threads search page, with the text of its own card. */
const READ_THREADS_POSTS = `(() => {
  const out = new Map();
  for (const a of document.querySelectorAll('a[href*="/post/"]')) {
    const m = /^\\/@([^/]+)\\/post\\/([^/?#]+)/.exec(a.getAttribute('href') || '');
    if (!m) continue;
    const key = m[2];
    // Climb while the ancestor still holds only this post: that ancestor is the post's card.
    let el = a, card = a;
    for (let i = 0; i < 12 && el.parentElement; i++) {
      el = el.parentElement;
      const codes = new Set([...el.querySelectorAll('a[href*="/post/"]')].map((x) => (/\\/post\\/([^/?#]+)/.exec(x.getAttribute('href') || '') || [])[1]).filter(Boolean));
      if (codes.size > 1) break;
      card = el;
    }
    const text = (card.innerText || '').trim();
    const prev = out.get(key);
    if (!prev || text.length > prev.text.length) out.set(key, { url: 'https://www.threads.com/@' + m[1] + '/post/' + m[2], text });
  }
  return [...out.values()];
})()`;

/** Card text starts with the handle, the age ("2h", "3d", "12/01/26") and UI words: keep the post itself. */
export function threadsPostText(cardText: string): string {
  const lines = cardText.split("\n").map((l) => l.trim()).filter(Boolean);
  const noise = /^(\d+\s?[smhdw]|\d{1,2}\/\d{1,2}\/\d{2,4}|·|follow|more|translate|verified|like|reply|repost|share|\d+(\.\d+)?[km]?|\d+\s*\/\s*\d+)$/i;
  // First line is the author's handle.
  const body = lines.slice(1).filter((l) => !noise.test(l));
  return body.join("\n");
}

export function threadsSessionQueries(keywords: string[]): string[] {
  return ["loker IT", "lowongan programmer", "we are hiring developer Indonesia", ...keywords.flatMap((k) => [`loker ${k}`, `hiring ${k}`])];
}

export async function threadsSessionSearch(keywords: string[], maxSearches: number, progress: (m: string) => void, errors: string[]): Promise<SourceJob[]> {
  const ctx = await openSession({ headless: true });
  const out: SourceJob[] = [];
  try {
    if (!(await signedIn(ctx, "threads"))) throw new LoginNeededError("threads");
    const page = ctx.pages()[0] ?? (await ctx.newPage());
    for (const q of threadsSessionQueries(keywords).slice(0, maxSearches)) {
      progress(`Threads (your login) — "${q}"`);
      try {
        await page.goto(`https://www.threads.com/search?q=${encodeURIComponent(q)}&serp_type=default&filter=recent`, { waitUntil: "domcontentloaded", timeout: 60_000 });
        if (/\/login/.test(page.url())) throw new LoginNeededError("threads");
        await page.waitForSelector('a[href*="/post/"]', { timeout: 20_000, state: "attached" }).catch(() => null);
        for (let i = 0; i < 3; i++) {
          await page.mouse.wheel(0, 2400);
          await pause(1200);
        }
        const posts = (await page.evaluate(READ_THREADS_POSTS)) as ThreadsPost[];
        for (const p of posts) {
          const text = threadsPostText(p.text);
          if (!text) continue;
          const job = mapThreads({ url: p.url, title: text.split("\n")[0], description: text.split("\n").slice(1).join("\n") }, `threads (login): ${q}`);
          if (!job || !job.posted_at || isThreadsJobPost(job)) continue;
          out.push(job);
        }
      } catch (e) {
        if (e instanceof LoginNeededError) throw e;
        errors.push(`Threads (login) "${q}": ${(e as Error).message.split("\n")[0].slice(0, 160)}`);
      }
      await pause(3000);
    }
  } finally {
    await ctx.close().catch(() => {});
  }
  return out;
}

// --- LinkedIn ------------------------------------------------------------------

const TPR: Record<SearchConfig["postedWithin"], string> = { day: "r86400", week: "r604800", month: "r2592000", any: "" };

export function linkedinSessionUrl(keywords: string, location: string, cfg: Pick<SearchConfig, "postedWithin" | "postedWithinHours">, remoteOnly: boolean): string {
  const p = new URLSearchParams({ keywords, location, sortBy: "DD" });
  const tpr = cfg.postedWithinHours ? `r${cfg.postedWithinHours * 3600}` : TPR[cfg.postedWithin];
  if (tpr) p.set("f_TPR", tpr);
  if (remoteOnly) p.set("f_WT", "2");
  return `https://www.linkedin.com/jobs/search/?${p}`;
}

interface RawCard {
  id: string;
  lines: string[];
  logo: string | null;
}

/** Runs in the page: job cards of the signed-in search results. Class names change often, so it reads by link shape. */
const READ_LINKEDIN_CARDS = `(() => {
  const out = new Map();
  for (const a of document.querySelectorAll('a[href*="/jobs/view/"]')) {
    const id = (/\\/jobs\\/view\\/(?:[^/?]*-)?(\\d{6,})/.exec(a.getAttribute('href') || '') || [])[1];
    if (!id || out.has(id)) continue;
    const card = a.closest('li, [data-job-id], [data-occludable-job-id]') || a.parentElement;
    const lines = ((card && card.innerText) || a.innerText || '').split('\\n').map((l) => l.trim()).filter(Boolean);
    const img = card && card.querySelector('img');
    out.set(id, { id, lines, logo: img ? img.getAttribute('src') : null });
  }
  return [...out.values()];
})()`;

const CARD_NOISE = /^(promoted|easy apply|viewed|applied|actively (reviewing|recruiting).*|be an early applicant|\d+ (applicants?|connections?).*|with verification|dismiss.*|save|saved|·)$/i;

export function mapLinkedinCard(raw: RawCard): JobCard | null {
  // The title is often printed twice (visible and screen-reader copy).
  const lines = raw.lines.filter((l, i, a) => !CARD_NOISE.test(l) && a.indexOf(l) === i).map((l) => l.replace(/\s+with verification$/i, ""));
  const [title, company, location] = lines;
  if (!title || !company) return null;
  return {
    externalId: raw.id,
    url: `https://www.linkedin.com/jobs/view/${raw.id}/`,
    title,
    company,
    companyUrl: null,
    companyLogo: raw.logo && /^https?:/.test(raw.logo) ? raw.logo : null,
    location: location ?? null,
    postedAt: null,
    postedAgo: null,
    salary: lines.find((l) => /(\$|USD|IDR|Rp|SGD|€|£)\s?\d/.test(l)) ?? null,
  };
}

/** Runs in the page: the description block of a signed-in job page. */
const READ_LINKEDIN_DETAIL = `(() => {
  const el = document.querySelector('#job-details') || document.querySelector('[class*="jobs-description__content"]') || document.querySelector('[class*="jobs-description"]') || document.querySelector('article');
  const body = document.body.innerText || '';
  return { html: el ? el.innerHTML : '', closed: /no longer accepting applications/i.test(body), easy: !!document.querySelector('button[aria-label*="Easy Apply"]') };
})()`;

export interface LinkedinSession {
  search(keywords: string, location: string, cfg: SearchConfig, remoteOnly: boolean): Promise<JobCard[]>;
  detail(externalId: string): Promise<(Pick<JobDetail, "descriptionHtml" | "descriptionText" | "applyType"> & { closed: boolean }) | null>;
  close(): Promise<void>;
}

export async function openLinkedinSession(): Promise<LinkedinSession> {
  const ctx = await openSession({ headless: true });
  if (!(await signedIn(ctx, "linkedin"))) {
    await ctx.close().catch(() => {});
    throw new LoginNeededError("linkedin");
  }
  const page: Page = ctx.pages()[0] ?? (await ctx.newPage());
  const guard = () => {
    if (/\/(login|checkpoint|authwall|uas\/)/.test(page.url())) throw new LoginNeededError("linkedin");
  };
  return {
    async search(keywords, location, cfg, remoteOnly) {
      await page.goto(linkedinSessionUrl(keywords, location, cfg, remoteOnly), { waitUntil: "domcontentloaded", timeout: 60_000 });
      guard();
      await page.waitForSelector('a[href*="/jobs/view/"]', { timeout: 25_000, state: "attached" }).catch(() => null);
      // The results list loads as it scrolls.
      for (let i = 0; i < 4; i++) {
        await page.mouse.move(300, 500);
        await page.mouse.wheel(0, 1600);
        await pause(900);
      }
      const raw = (await page.evaluate(READ_LINKEDIN_CARDS)) as RawCard[];
      await pause(2500);
      return raw.map(mapLinkedinCard).filter((c): c is JobCard => !!c);
    },
    async detail(externalId) {
      await page.goto(`https://www.linkedin.com/jobs/view/${externalId}/`, { waitUntil: "domcontentloaded", timeout: 60_000 });
      guard();
      await page.waitForSelector('#job-details, [class*="jobs-description"]', { timeout: 20_000, state: "attached" }).catch(() => null);
      const d = (await page.evaluate(READ_LINKEDIN_DETAIL)) as { html: string; closed: boolean; easy: boolean };
      await pause(3500);
      if (!d.html) return null;
      return { descriptionHtml: d.html, descriptionText: htmlToText(d.html), applyType: d.easy ? "easy_apply" : "external", closed: d.closed };
    },
    close: () => ctx.close().catch(() => {}),
  };
}
