import * as cheerio from "cheerio";
import sharp from "sharp";
import dns from "node:dns/promises";
import fs from "node:fs";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { companyKey, usableLogo } from "./company-logo";
import { DATA_DIR } from "./db";
import { ACTIVE_STAGES, type Stage } from "./types";
import * as repo from "./repo";

/**
 * Finds missing company logos, only where the job itself comes from: its own page, or another job of the same
 * company on the same site. Never by searching for the name elsewhere: two companies can share a name, and a wrong
 * logo is worse than initials. Only the address is stored. A company without a logo is tried again after a month.
 */

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const DAY_MS = 86_400_000;
const RETRY_MS = 30 * DAY_MS;
const MAX_PAGE_BYTES = 4_000_000;
const PAGES_PER_COMPANY = 3;
/** LinkedIn stops answering after a handful of quick requests, and the job search needs it more than the logos do. */
const LINKEDIN = "www.linkedin.com";
const LINKEDIN_PER_RUN = 6;
const REST_MS = 60 * 60_000;
const CHECKED_FILE = path.join(DATA_DIR, "logo-checks.json");

export interface LogoRow {
  id: number;
  source: string;
  external_id: string;
  url: string;
  company: string;
  company_logo: string | null;
  stage: Stage;
}

// --- Reading a page ------------------------------------------------------------

const abs = (src: string | undefined, base: string): string | null => {
  try {
    return src ? usableLogo(new URL(src, base).href) : null;
  } catch {
    return null;
  }
};

/** The employer's logo in the page's own job data (schema.org JobPosting). */
function fromJobData(node: unknown): string | null {
  if (Array.isArray(node)) {
    for (const n of node) {
      const hit = fromJobData(n);
      if (hit) return hit;
    }
    return null;
  }
  if (!node || typeof node !== "object") return null;
  const o = node as Record<string, unknown>;
  if (o["@graph"]) return fromJobData(o["@graph"]);
  if (![o["@type"]].flat().includes("JobPosting")) return null;
  const org = [o.hiringOrganization].flat()[0] as Record<string, unknown> | undefined;
  const logo = [org?.logo].flat()[0];
  if (typeof logo === "string") return logo;
  const image = logo as Record<string, unknown> | undefined;
  return typeof image?.url === "string" ? image.url : typeof image?.contentUrl === "string" ? image.contentUrl : null;
}

/** The logo of `company` on a job page: from the job data, else from an image that is labelled with this company's name. */
export function logoFromPage(html: string, pageUrl: string, company: string): string | null {
  const $ = cheerio.load(html);
  for (const el of $('script[type="application/ld+json"]').toArray()) {
    try {
      const hit = abs(fromJobData(JSON.parse($(el).text())) ?? undefined, pageUrl);
      if (hit) return hit;
    } catch {
      /* broken job data: the images may still help */
    }
  }
  const key = companyKey(company);
  if (!key) return null;
  for (const el of $("img").toArray()) {
    const img = $(el);
    // "Visa", "Visa logo", "Logo Visa". The page's own logo, or that of another company in a list, has another name.
    const label = companyKey((img.attr("alt") ?? "").replace(/\b(logo( image)?( for)?|image)\b/gi, " "));
    if (!label || (label !== key && !(Math.min(label.length, key.length) >= 5 && (key.startsWith(label) || label.startsWith(key)) && /logo/i.test(img.attr("alt") ?? "")))) continue;
    const hit = abs(img.attr("data-delayed-url") || img.attr("data-src") || img.attr("src"), pageUrl);
    if (hit) return hit;
  }
  if (!ownSite(pageUrl, key)) return null;
  // The company's own website: its touch icon is made to be shown as a small square.
  for (const rel of ["apple-touch-icon", "apple-touch-icon-precomposed", "icon"]) {
    const icon = $(`link[rel~="${rel}"]`).toArray().map((el) => $(el).attr("href")).find((href) => href && !/\.ico(\?|$)|^data:/i.test(href));
    const hit = abs(icon, pageUrl);
    if (hit) return hit;
  }
  return null;
}

/** "careers.softwire.com" belongs to Softwire; "jobs.lever.co/palantir" does not belong to Palantir. */
function ownSite(pageUrl: string, key: string): boolean {
  const parts = new URL(pageUrl).hostname.toLowerCase().split(".");
  // The part before the ending, which can be double: "acme.co.id".
  const name = parts.at(parts.length > 2 && (parts.at(-2) ?? "").length <= 3 ? -3 : -2)?.replace(/-/g, "") ?? "";
  return name.length >= 4 && (name === key || (Math.min(name.length, key.length) >= 5 && (key.startsWith(name) || name.startsWith(key))));
}

// --- Fetching ------------------------------------------------------------------

class Blocked extends Error {}

/** Addresses that are not on the public internet: own network, this computer, reserved ranges. */
const NOT_PUBLIC = new net.BlockList();
for (const [range, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24], ["224.0.0.0", 3]] as const) NOT_PUBLIC.addSubnet(range, bits, "ipv4");
// Inside the public IPv6 range, these carry an IPv4 address or are only for documents.
for (const [range, bits] of [["2001::", 23], ["2001:db8::", 32], ["2002::", 16]] as const) NOT_PUBLIC.addSubnet(range, bits, "ipv6");
const PUBLIC_V6 = new net.BlockList();
PUBLIC_V6.addSubnet("2000::", 3, "ipv6");

/** Judged by value, not by text: "::ffff:7f00:1" is 127.0.0.1. Of IPv6 only the public range passes. */
function privateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return NOT_PUBLIC.check(ip, "ipv4");
  return !net.isIPv6(ip) || !PUBLIC_V6.check(ip, "ipv6") || NOT_PUBLIC.check(ip, "ipv6");
}

/**
 * The address to connect to for a job link, or null when it must not be read. Job links come from the internet: one of
 * them must never make this computer read its own network. A VPN can add private addresses to a public name, so one
 * public address is enough, and `download` connects to exactly that one.
 */
export async function publicAddress(url: string, lookup: (host: string) => Promise<{ address: string; family: number }[]> = (h) => dns.lookup(h, { all: true })): Promise<{ address: string; family: number } | null> {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || (u.port && u.port !== "443") || u.username || u.password) return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) return privateAddress(host) ? null : { address: host, family: net.isIP(host) };
  if (!host.includes(".")) return null;
  const open = (await lookup(host)).filter((f) => !privateAddress(f.address));
  return open.find((f) => f.family === 4) ?? open[0] ?? null;
}

interface Answer {
  status: number;
  location?: string;
  body: Buffer;
}

function read(url: string, to: { address: string; family: number }): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      headers: { "user-agent": UA, accept: "text/html,image/*;q=0.9,*/*;q=0.5", "accept-encoding": "identity" },
      signal: AbortSignal.timeout(12_000),
      lookup: (_host, options, done) => (options.all ? done(null, [to]) : done(null, to.address, to.family)),
    }, (res) => {
      const chunks: Buffer[] = [];
      let size = 0;
      const finish = () => resolve({ status: res.statusCode ?? 0, location: res.headers.location, body: Buffer.concat(chunks) });
      res.on("data", (c: Buffer) => {
        size += c.length;
        chunks.push(c);
        // The logo stands at the top of a page: the first part is enough.
        if (size > MAX_PAGE_BYTES) {
          finish();
          res.destroy();
        }
      });
      res.on("end", finish);
      res.on("error", reject);
    });
    req.on("error", reject);
  });
}

/** Null when it is gone. Throws when the site or the connection did not give an answer. */
async function download(url: string): Promise<{ body: Buffer; url: string } | null> {
  let next = url;
  for (let hop = 0; hop < 4; hop++) {
    const to = await publicAddress(next);
    if (!to) return null;
    const res = await read(next, to);
    if (res.status >= 300 && res.status < 400 && res.location) {
      next = new URL(res.location, next).href;
      continue;
    }
    // LinkedIn uses 999. A 403 is a bot wall: asking again in a minute gives the same.
    if (res.status === 429 || res.status === 999) throw new Blocked(`HTTP ${res.status}`);
    return res.status >= 200 && res.status < 300 ? { body: res.body, url: next } : null;
  }
  return null;
}

/** Can you see it in the app? Career pages with a dark top bar have a white logo, which is nothing on a white square. */
export async function showsOnWhite(image: Buffer): Promise<boolean> {
  try {
    const grey = await sharp(image, { limitInputPixels: 40_000_000 }).resize(48, 48, { fit: "inside" }).flatten({ background: "#ffffff" }).greyscale().raw().toBuffer();
    return grey.filter((v) => v < 225).length >= grey.length * 0.015;
  } catch {
    return false; // No picture, or one that a browser may not draw either.
  }
}

const GUEST = "https://www.linkedin.com/jobs-guest";

/** The page that shows this job without a login. Null for links that are no web page. */
export function jobPage(row: Pick<LogoRow, "source" | "external_id" | "url">): string | null {
  const id = row.source === "linkedin" && /^\d{6,}$/.test(row.external_id) ? row.external_id : /linkedin\.com\/jobs\/view\/(?:[^/?#]*-)?(\d{6,})/.exec(row.url)?.[1];
  if (id) return `${GUEST}/jobs/api/jobPosting/${id}`;
  // A link into a mailbox is no page about the job.
  return /^https:\/\//i.test(row.url) && !/^https:\/\/(mail\.google\.com|outlook\.)/i.test(row.url) ? row.url : null;
}

// --- Filling in ----------------------------------------------------------------

/** `tried`: company key to the time of a search without a result. `rest`: site to the time until which it is left alone. */
interface Checks {
  tried: Record<string, number>;
  rest: Record<string, number>;
}

function readChecks(): Checks {
  try {
    const c = JSON.parse(fs.readFileSync(CHECKED_FILE, "utf8")) as Partial<Checks>;
    return { tried: c.tried ?? {}, rest: c.rest ?? {} };
  } catch {
    return { tried: {}, rest: {} };
  }
}

const RANK: Partial<Record<Stage, number>> = { ready: 0, shortlisted: 1, new: 2, rejected: 3 };
const rank = (s: Stage) => (ACTIVE_STAGES.includes(s) ? 0 : (RANK[s] ?? 9));

/** Where the job is published. Jobs added by hand or found on the web come from many sites. */
const siteOf = (row: LogoRow) => {
  const page = jobPage(row);
  return page ? new URL(page).hostname.replace(/^www\./, "") : `#${row.id}`;
};

/** Companies without a logo, per site, those that the user sees most first. Pure, for the tests. */
export function planLogos(rows: LogoRow[]): { borrow: { ids: number[]; logo: string }[]; find: { key: string; ids: number[]; rows: LogoRow[] }[] } {
  const groups = new Map<string, LogoRow[]>();
  for (const row of rows) {
    const company = companyKey(row.company);
    const key = `${siteOf(row)} ${company}`;
    if (company) groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const borrow: { ids: number[]; logo: string }[] = [];
  const find: { key: string; ids: number[]; rows: LogoRow[] }[] = [];
  for (const [key, all] of groups) {
    const without = all.filter((r) => !usableLogo(r.company_logo));
    if (!without.length) continue;
    const ids = without.map((r) => r.id);
    // Rows come newest first: a company that changed its logo shows the new one.
    const known = all.map((r) => usableLogo(r.company_logo)).find(Boolean);
    if (known) borrow.push({ ids, logo: known });
    // Nobody looks at skipped jobs, so they are not worth a request.
    else if (all.some((r) => r.stage !== "skipped")) find.push({ key, ids, rows: all });
  }
  const best = (g: { rows: LogoRow[] }) => Math.min(...g.rows.map((r) => rank(r.stage)));
  return { borrow, find: find.sort((a, b) => best(a) - best(b)) };
}

export interface LogoResult {
  borrowed: number;
  found: number;
  tried: number;
  left: number;
}

/** Fill in missing logos of the current owner. Reads at most `limit` companies' pages. */
export async function fillLogos(o: { limit?: number; pauseMs?: number; progress?: (m: string) => void } = {}): Promise<LogoResult> {
  const { limit = 15, pauseMs = 2000, progress = () => {} } = o;
  const { borrow, find } = planLogos(await repo.logoRows());
  let borrowed = 0;
  for (const b of borrow) borrowed += await repo.setLogo(b.ids, b.logo);

  const checks = readChecks();
  const todo = find.filter((f) => !(Date.now() - (checks.tried[f.key] ?? 0) < RETRY_MS));
  const wait = () => new Promise<void>((r) => setTimeout(r, pauseMs + Math.random() * pauseMs * 0.5));
  let linkedin = 0;
  const closed = (host: string) => (checks.rest[host] ?? 0) > Date.now() || (host === LINKEDIN && linkedin >= LINKEDIN_PER_RUN);
  let found = 0;
  let tried = 0;
  for (const company of todo) {
    if (tried >= limit) break;
    const name = company.rows[0].company;
    const pages = [...new Set(company.rows.map(jobPage).filter((p): p is string => !!p))].slice(0, PAGES_PER_COMPANY);
    const steps = pages.map((p) => [new URL(p).hostname, async () => {
      const page = await download(p);
      const url = page && logoFromPage(page.body.toString("utf8"), page.url, name);
      const image = url && (await download(url));
      return image && (await showsOnWhite(image.body)) ? url : null;
    }] as const);
    // Every place to look is resting: another company can use this turn.
    if (steps.every(([host]) => closed(host))) continue;
    tried++;
    let logo: string | null = null;
    // False when a site was not asked or refused to answer: then this company gets another chance later.
    let complete = true;
    let unreachable = false;
    for (const [host, step] of steps) {
      if (closed(host)) {
        complete = false;
        continue;
      }
      if (host === LINKEDIN) linkedin++;
      try {
        logo = await step();
      } catch (e) {
        if (e instanceof Blocked) checks.rest[host] = Date.now() + REST_MS;
        else unreachable = true;
        complete = false;
      }
      await wait();
      if (logo) break;
    }
    if (logo) {
      found++;
      await repo.setLogo(company.ids, logo);
    } else if (complete) checks.tried[company.key] = Date.now();
    // A dead site gets another chance tomorrow. Asked again every time, a handful of them would keep all others waiting for ever.
    else if (unreachable) checks.tried[company.key] = Date.now() - RETRY_MS + DAY_MS;
    progress(`${logo ? "✓" : "-"} ${name}${logo ? ` (${new URL(logo).hostname})` : complete ? ": its page shows no logo" : ": the site refused, later again"}`);
  }
  if (tried) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(CHECKED_FILE, JSON.stringify(checks));
  }
  return { borrowed, found, tried, left: todo.length - found };
}
