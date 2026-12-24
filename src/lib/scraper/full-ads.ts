/**
 * Full job ads. JobStreet and Glints search cards only carry a teaser or a few tags; the job
 * page has the full ad (JobStreet also lists the employer's screening questions). Both open
 * fine in headless Chrome (plain fetch hits a bot wall on JobStreet).
 *
 * The page is read as a plain tree (tag + children, text as strings) and turned into HTML here,
 * with a short tag whitelist and every text escaped: the app renders description_html as is.
 */
import type { Page } from "playwright";
import { openChrome } from "./chrome";
import { jobStreetMode, withMode } from "./sources";

/** Marks a description that already holds the full ad, so it is not fetched again. */
export const fullAdMark = (source: string) => `<!-- ${source}:full -->`;
/** SQL LIKE pattern matching any source's mark. */
export const FULL_AD_LIKE = "%:full -->%";
/** Sources whose search results lack the full ad. */
export const FULL_AD_SOURCES = ["jobstreet", "glints"] as const;

/** Page text of a closed posting (LinkedIn, Glints in English and Indonesian, JobStreet, Kalibrr). */
export const CLOSED_TEXT =
  /no longer accepting applications|this job (was|is|has been) closed|no longer advertised|this job (has )?expired|job is no longer available|lowongan (ini )?((sudah|telah) )?(ditutup|tidak tersedia)/i;

/**
 * Why a job page shows a closed posting, or null when it does not.
 * Glints marks closed jobs in the title ("… (Closed) | Glints") and drops the JobPosting data.
 */
export function closedReason(status: number | null, title: string, text: string): string | null {
  if (status === 404 || status === 410) return "posting removed";
  if (/\(closed\)/i.test(title) || CLOSED_TEXT.test(text)) return "no longer accepting applications";
  return null;
}

/** A job page as read: the ad (null when the page has none) and whether the posting is closed. */
export interface PageRead<T> {
  detail: T | null;
  closed: string | null;
}

async function openJobPage(page: Page, url: string, selector: string): Promise<string | null> {
  const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForSelector(selector, { timeout: 20_000, state: "attached" }).catch(() => null);
  const [title, text] = await Promise.all([page.title(), page.evaluate(() => document.body?.innerText ?? "")]);
  return closedReason(res?.status() ?? null, title, text);
}

export type Tree = string | [tag: string, children: Tree[]];

export interface JobStreetDetail {
  tree: Tree[];
  text: string;
  questions: string[];
  workType: string;
  salary: string;
  classification: string;
  /** "Bandung, West Java (Remote)": the only place on the page that says how you work. */
  location: string;
}

const TAGS: Record<string, string> = { P: "p", UL: "ul", OL: "ol", LI: "li", STRONG: "strong", B: "strong", EM: "em", I: "em", BR: "br", H1: "h3", H2: "h3", H3: "h3", H4: "h4", H5: "h4", H6: "h4" };
const BLOCK = new Set(["P", "UL", "OL", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "DIV", "SECTION"]);

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Tree -> safe HTML: whitelisted tags without attributes, text escaped, everything else unwrapped. */
export function safeHtml(nodes: Tree[]): string {
  return nodes
    .map((n) => {
      if (typeof n === "string") return esc(n);
      const [tag, children] = n;
      const inner = safeHtml(children);
      const t = TAGS[tag];
      if (t === "br") return "<br>";
      if (t) return inner.trim() ? `<${t}>${inner}</${t}>` : "";
      // A div of plain text is a paragraph; a div of blocks is just a wrapper.
      if (tag === "DIV" || tag === "SECTION") {
        const hasBlock = children.some((c) => typeof c !== "string" && BLOCK.has(c[0]));
        return hasBlock || !inner.trim() ? inner : `<p>${inner}</p>`;
      }
      return inner;
    })
    .join("");
}

/** The job's description fields from the page: full ad, then the employer questions. */
export function jobStreetDescription(d: JobStreetDetail): { description_html: string; description_text: string } {
  const qHtml = d.questions.length ? `<h3>Employer questions</h3><ul>${d.questions.map((q) => `<li>${esc(q)}</li>`).join("")}</ul>` : "";
  const qText = d.questions.length ? `\n\nEmployer questions:\n${d.questions.map((q) => `• ${q}`).join("\n")}` : "";
  return {
    description_html: `${fullAdMark("jobstreet")}${safeHtml(d.tree)}${qHtml}`,
    description_text: `${d.text.trim()}${qText}`,
  };
}

/** Runs inside the job page; a plain string so tsx/esbuild adds no helpers to it. */
const READ_JOBSTREET_DETAIL = `(() => {
  const SKIP = new Set(["SCRIPT", "STYLE", "SVG", "BUTTON", "IMG", "NOSCRIPT"]);
  const tree = (el) => Array.from(el.childNodes).map((n) => {
    if (n.nodeType === 3) return n.textContent;
    if (n.nodeType !== 1 || SKIP.has(n.tagName)) return "";
    return [n.tagName, tree(n)];
  }).filter((x) => x !== "");
  const one = (k) => ((document.querySelector('[data-automation="' + k + '"]') || {}).textContent || "").trim();
  const ad = document.querySelector('[data-automation="jobAdDetails"]');
  if (!ad) return null;
  const heading = Array.from(document.querySelectorAll("h2,h3")).find((h) => /employer questions|pertanyaan (dari )?(perusahaan|pemberi kerja)/i.test(h.textContent || ""));
  // The questions list sits next to its heading: climb a few levels at most, and only take
  // list items that come after the heading, so the ad's own bullets are never picked up.
  let box = heading ? heading.parentElement : null;
  for (let up = 0; box && !box.querySelector("li") && up < 3; up++) box = box.parentElement;
  const after = (l) => heading && (heading.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING) && !ad.contains(l);
  return {
    tree: tree(ad),
    text: ad.innerText,
    questions: box ? Array.from(box.querySelectorAll("li")).filter(after).map((l) => (l.textContent || "").trim()).filter(Boolean) : [],
    workType: one("job-detail-work-type"),
    salary: one("job-detail-salary"),
    classification: one("job-detail-classifications"),
    location: one("job-detail-location"),
  };
})()`;

export async function readJobStreetDetail(page: Page, externalId: string): Promise<PageRead<JobStreetDetail>> {
  const closed = await openJobPage(page, `https://id.jobstreet.com/job/${encodeURIComponent(externalId)}`, '[data-automation="jobAdDetails"]');
  return { detail: (await page.evaluate(READ_JOBSTREET_DETAIL)) as JobStreetDetail | null, closed };
}

// --- Glints -------------------------------------------------------------------

export interface GlintsDetail {
  /** The ad's HTML (from the page's schema.org JobPosting), read as a tree. */
  tree: Tree[];
  text: string;
  /** Skills, experience, education and benefits the posting lists. */
  requirements: string[];
  employmentType: string;
  category: string;
  /** The posting's exact pay range (the search card rounds it, e.g. "Rp 1-1 jt"). */
  pay?: { min: number; max: number; currency: string; unit: string } | null;
  closed: boolean;
  /** The posting date in the page data. Not every search card has one. */
  posted?: string;
}

/**
 * Runs inside the Glints job page: the JobPosting JSON-LD has the full description as HTML.
 * Some pages ship without it; their ad is then read from the rendered description box.
 */
const READ_GLINTS_DETAIL = `(() => {
  const SKIP = new Set(["SCRIPT", "STYLE", "SVG", "BUTTON", "IMG", "NOSCRIPT"]);
  const tree = (el) => Array.from(el.childNodes).map((n) => {
    if (n.nodeType === 3) return n.textContent;
    if (n.nodeType !== 1 || SKIP.has(n.tagName)) return "";
    return [n.tagName, tree(n)];
  }).filter((x) => x !== "");
  const all = [];
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try { const v = JSON.parse(s.textContent || ""); all.push(...(Array.isArray(v) ? v : [v])); } catch (e) {}
  }
  const closed = /this job (was|is|has been) closed|job is no longer available/i.test(document.body.innerText || "");
  const jp = all.find((x) => x && x["@type"] === "JobPosting");
  if (!jp || !jp.description) {
    const box = document.querySelector('[class*="JobDescriptionsc__DescriptionContainer"]');
    if (!box) return null;
    return { tree: tree(box), text: box.innerText || "", requirements: [], employmentType: "", category: "", closed };
  }
  const doc = new DOMParser().parseFromString(String(jp.description), "text/html");
  const flat = (v) => v == null ? [] : Array.isArray(v) ? v.flatMap(flat) : typeof v === "object" ? Object.entries(v).filter(([k]) => k[0] !== "@").flatMap(([k, x]) => k === "monthsOfExperience" ? [Math.round(Number(x) / 12 * 10) / 10 + "+ years experience"] : flat(x)) : [String(v)];
  const reqs = [];
  const skills = flat(jp.skills).flatMap((x) => x.split(",")).map((x) => x.trim()).filter(Boolean);
  if (skills.length) reqs.push("Skills: " + skills.join(", "));
  const exp = flat(jp.experienceRequirements).join(", ");
  if (exp) reqs.push("Experience: " + exp);
  const edu = flat(jp.educationRequirements).join(", ");
  if (edu) reqs.push("Education: " + edu);
  const ben = flat(jp.jobBenefits).join(", ");
  if (ben) reqs.push("Benefits: " + ben);
  return {
    tree: tree(doc.body),
    text: doc.body.innerText || doc.body.textContent || "",
    requirements: reqs,
    employmentType: flat(jp.employmentType).join(", "),
    pay: (() => {
      const b = jp.baseSalary;
      const v = b && b.value;
      if (!v) return null;
      const min = Number(v.minValue ?? v.value) || 0;
      const max = Number(v.maxValue ?? v.value) || 0;
      return min || max ? { min, max, currency: String(b.currency || "IDR"), unit: String(v.unitText || "MONTH") } : null;
    })(),
    category: flat(jp.occupationalCategory).join(", "),
    posted: String(jp.datePosted || ""),
    closed,
  };
})()`;

/** {min 1000000, max 1500000, IDR, MONTH} -> "Rp 1–1.5 jt /month". */
export function formatPay(p: { min: number; max: number; currency: string; unit: string }): string {
  const per = /year/i.test(p.unit) ? " /year" : /hour/i.test(p.unit) ? " /hour" : /day/i.test(p.unit) ? " /day" : /week/i.test(p.unit) ? " /week" : " /month";
  const hi = p.max || p.min;
  let lo = p.min || p.max;
  // "1,000,000–1,000,001" is one figure typed as a range.
  if (hi && (hi - lo) / hi < 0.02) lo = hi;
  if (p.currency.toUpperCase() === "IDR") {
    const jt = (n: number) => String(Math.round((n / 1e6) * 10) / 10);
    if (lo === hi) return `Rp ${jt(hi)} jt${per}`;
    // A narrow range that rounds to one number ("1–1 jt") is written out in full.
    if (jt(lo) === jt(hi)) return `Rp ${lo.toLocaleString("id-ID")}–${hi.toLocaleString("id-ID")}${per}`;
    return `Rp ${jt(lo)}–${jt(hi)} jt${per}`;
  }
  const f = (n: number) => n.toLocaleString("en-US");
  return `${p.currency.toUpperCase()} ${lo === hi ? f(hi) : `${f(lo)}–${f(hi)}`}${per}`;
}

export function glintsDescription(d: GlintsDetail): { description_html: string; description_text: string } {
  const rHtml = d.requirements.length ? `<h3>Job requirements</h3><ul>${d.requirements.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>` : "";
  const rText = d.requirements.length ? `\n\nJob requirements:\n${d.requirements.map((r) => `• ${r}`).join("\n")}` : "";
  // Glints ads use "<p><br></p>" as spacing: drop the empty paragraphs it leaves behind.
  const body = safeHtml(d.tree).replace(/<p>(\s|<br>)*<\/p>/g, "");
  return { description_html: `${fullAdMark("glints")}${body}${rHtml}`, description_text: `${d.text.replace(/\n{3,}/g, "\n\n").trim()}${rText}` };
}

export async function readGlintsDetail(page: Page, url: string): Promise<PageRead<GlintsDetail>> {
  // The address comes out of the database, and an imported job can carry any.
  if (!/^https:\/\/([\w-]+\.)*glints\.com\//i.test(url)) throw new Error(`Not a Glints page: ${url.slice(0, 80)}`);
  const closed = await openJobPage(page, url, '[class*="JobDescriptionsc__DescriptionContainer"]');
  const detail = (await page.evaluate(READ_GLINTS_DETAIL)) as GlintsDetail | null;
  return { detail, closed: closed ?? (detail?.closed ? "no longer accepting applications" : null) };
}

// --- Enrich --------------------------------------------------------------------

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

export type FullAdJob = { id: number; source: string; stage: string; external_id: string; url: string; employment_type: string | null; salary: string | null; job_function: string | null; location: string | null; posted_at: string | null };

/**
 * Open each job page (JobStreet, Glints) and store the full ad.
 * A closed posting has no ad left: it moves to Skipped (when not yet reviewed) and is not fetched again.
 * One shared headless Chrome; a page that fails is reported and the teaser is kept.
 */
/** What the job page knows and the search card did not. */
export function pageFacts(job: Pick<FullAdJob, "location" | "posted_at">, page: { location?: string; posted?: string }): { location?: string; posted_at?: string } {
  const mode = jobStreetMode(page.location ?? "");
  const posted = page.posted ? Date.parse(page.posted) : NaN;
  return {
    ...(mode && !jobStreetMode(job.location ?? "") ? { location: withMode(job.location || "Indonesia", mode) } : {}),
    ...(!job.posted_at && posted <= Date.now() ? { posted_at: new Date(posted).toISOString() } : {}),
  };
}

/** Prefix the job's description with the fetched mark without changing it. */
async function markFetched(job: FullAdJob) {
  const { getDb } = await import("../db");
  await getDb()`update jobs set description_html = ${fullAdMark(job.source)} || coalesce(description_html, '')
    where id = ${job.id} and coalesce(description_html, '') not like ${FULL_AD_LIKE}`;
}

export async function enrichFullAds(jobs: FullAdJob[], progress: (m: string) => void, beforeJob?: () => Promise<void>): Promise<{ updated: number; closed: number; failed: number }> {
  const todo = jobs.filter((j) => (FULL_AD_SOURCES as readonly string[]).includes(j.source));
  if (!todo.length) return { updated: 0, closed: 0, failed: 0 };
  const repo = await import("../repo");
  const browser = await openChrome();
  let updated = 0;
  let closed = 0;
  let failed = 0;
  try {
    const page = await browser.newPage({ userAgent: UA, locale: "id-ID" });
    for (const [i, job] of todo.entries()) {
      // Outside the try below: a stop request must end the loop, not count as a failed job.
      await beforeJob?.();
      progress(`Full job ads ${i + 1}/${todo.length}`);
      try {
        let patch: Parameters<typeof repo.updateJob>[1] | null = null;
        let closedAs: string | null = null;
        if (job.source === "jobstreet") {
          const { detail: d, closed: c } = await readJobStreetDetail(page, job.external_id);
          closedAs = c;
          if (d && d.text.trim()) {
            patch = {
              ...jobStreetDescription(d),
              ...pageFacts(job, { location: d.location }),
              ...(!job.employment_type && d.workType ? { employment_type: d.workType } : {}),
              ...(!job.salary && d.salary ? { salary: d.salary } : {}),
              ...(!job.job_function && d.classification ? { job_function: d.classification } : {}),
            };
          }
        } else {
          const { detail: d, closed: c } = await readGlintsDetail(page, job.url);
          closedAs = c;
          if (d && d.text.trim()) {
            patch = {
              ...glintsDescription(d),
              ...pageFacts(job, { posted: d.posted }),
              ...(!job.employment_type && d.employmentType ? { employment_type: d.employmentType } : {}),
              ...(!job.job_function && d.category ? { job_function: d.category } : {}),
              ...(!job.salary && d.pay ? { salary: formatPay(d.pay) } : {}),
            };
          }
        }
        if (closedAs) {
          // Closed pages can still show the ad: keep it, but take the job off the to-review list.
          closed++;
          if (patch) await repo.updateJob(job.id, patch);
          await repo.skipJob(job.id, closedAs, `Expired: ${closedAs}`);
          // No ad to store: mark the job anyway, so `enrich:ads` does not open it again every run.
          if (!patch) await markFetched(job);
          continue;
        }
        if (!patch) {
          failed++;
          progress(`${job.source} ${job.external_id}: no job ad on the page`);
          continue;
        }
        await repo.updateJob(job.id, patch);
        updated++;
      } catch (e) {
        failed++;
        progress(`${job.source} ${job.external_id}: ${(e as Error).message.slice(0, 120)}`);
      }
      await new Promise((r) => setTimeout(r, 800));
    }
  } finally {
    await browser.close();
  }
  return { updated, closed, failed };
}
