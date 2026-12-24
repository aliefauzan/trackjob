import { safeHref } from "./safe-href";
import { z } from "zod";

/**
 * CV2: the layout + checker from the `job-apply-cv` skill in Portfolio_V3
 * (.claude/skills/job-apply-cv/scripts/build-cv.mjs and check-cv.mjs), ported
 * so TrackJob renders and verifies tailored CVs the same way the skill does.
 */

// ---------------------------------------------------------------------------
// Schema (matches assets/examples/*.json in the skill)
// ---------------------------------------------------------------------------

const linkSchema = z.object({ text: z.string(), url: z.string().optional() });

export const cv2EntrySchema = z.object({
  title: z.string(),
  org: z.string().optional(),
  date: z.string(),
  meta: z.string().optional(),
  link: z.object({ text: z.string(), url: z.string() }).optional(),
  bullets: z.array(z.string()).optional(),
  stack: z.string().optional(),
});

export const cv2SectionSchema = z.discriminatedUnion("type", [
  z.object({ title: z.string(), type: z.literal("text"), text: z.string() }),
  z.object({ title: z.string(), type: z.literal("skills"), items: z.array(z.object({ label: z.string(), value: z.string() })) }),
  z.object({ title: z.string(), type: z.literal("entries"), items: z.array(cv2EntrySchema) }),
  z.object({ title: z.string(), type: z.literal("list"), items: z.array(z.string()), columns: z.number().int().optional() }),
]);

export const cv2Schema = z.object({
  meta: z.object({
    layout: z.literal("cv2").optional(),
    lang: z.enum(["en", "id"]),
    fileName: z.string().describe("PDF file stem, e.g. Umar_Muhdhor_CV_iOS_Developer"),
    role: z.string().optional(),
  }),
  header: z.object({
    name: z.string(),
    headline: z.string().optional(),
    contacts: z.array(linkSchema),
    summary: z.string().optional(),
  }),
  sections: z.array(cv2SectionSchema),
});
export type Cv2 = z.infer<typeof cv2Schema>;

export const requirementSchema = z.object({
  id: z.string(),
  priority: z.enum(["must", "nice", "resp"]),
  text: z.string().describe("verbatim from the posting"),
  keywords: z.array(z.string()).describe("exact term(s), in the posting's spelling, the CV must contain"),
  status: z.enum(["covered", "gap"]),
  evidence: z.string().describe("content-library key / project id, or why it is a gap"),
});
export type Requirement = z.infer<typeof requirementSchema>;

export const requirementSpecSchema = z.object({
  role: z.string(),
  company: z.string(),
  constraints: z.object({
    headline: z.string().optional(),
    fileName: z.string().optional(),
    lang: z.enum(["en", "id"]).optional(),
    maxPages: z.number().int().optional(),
  }),
  requirements: z.array(requirementSchema),
});
export type RequirementSpec = z.infer<typeof requirementSpecSchema>;

export function isCv2(value: unknown): boolean {
  return !!value && typeof value === "object" && "sections" in value && "header" in value;
}

// ---------------------------------------------------------------------------
// Renderer (port of build-cv.mjs, cv2 layout)
// ---------------------------------------------------------------------------

const esc = (s = "") =>
  String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
// Allow **bold** inside text fields; everything else is escaped.
const rich = (s = "") => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
const link = (text: string, url?: string) => {
  const href = url && safeHref(url);
  return href ? `<a href="${esc(href)}">${rich(text)}</a>` : rich(text);
};
const ul = (items: string[], cls = "") => `<ul${cls ? ` class="${cls}"` : ""}>${items.map((t) => `<li>${rich(t)}</li>`).join("")}</ul>`;

const CSS = `
  @page { size: A4; margin: 11mm 13mm; }
  body { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; font-size: 9pt; line-height: 1.33; }
  a { text-decoration: none; }
  header { text-align: center; margin-bottom: 9pt; }
  h1 { font-size: 21pt; letter-spacing: 0.04em; font-weight: 700; text-transform: uppercase; }
  .headline { font-size: 11pt; font-weight: 600; margin: 2pt 0 4pt; }
  .contacts { font-size: 8.6pt; }
  .contacts span { white-space: nowrap; }
  .contacts span + span::before { content: "|"; margin: 0 6pt; }
  section { margin-top: 6.5pt; }
  h2 { font-size: 9.8pt; text-transform: uppercase; letter-spacing: 0.08em; border-bottom: 0.9pt solid #000; padding-bottom: 1.5pt; margin-bottom: 3.5pt; break-after: avoid; }
  .text { text-align: justify; }
  .entry { margin-bottom: 4.5pt; break-inside: avoid; }
  .row { display: flex; justify-content: space-between; gap: 10pt; align-items: baseline; }
  .title { font-weight: 700; }
  .date { white-space: nowrap; font-size: 8.8pt; }
  .meta { font-style: italic; font-size: 8.8pt; }
  .meta a { font-style: normal; }
  .stack { font-size: 8.5pt; margin-top: 1pt; }
  .stack b { font-weight: 600; }
  ul { margin-top: 1.5pt; padding-left: 12pt; }
  li { margin-bottom: 1pt; }
  ul.skills { list-style: none; padding-left: 0; margin-top: 0; }
  ul.skills li { margin-bottom: 1.2pt; }
  ul.cols { columns: 2; column-gap: 18pt; }
  ul.cols li { break-inside: avoid; }
  .group { font-weight: 700; font-style: italic; margin-top: 2pt; }`;

function renderEntry(it: z.infer<typeof cv2EntrySchema>) {
  const meta = [it.meta && rich(it.meta), it.link && link(it.link.text, it.link.url)].filter(Boolean);
  return `<div class="entry">
    <div class="row"><div><span class="title">${rich(it.title)}</span>${it.org ? ` · ${rich(it.org)}` : ""}</div><div class="date">${esc(it.date)}</div></div>
    ${meta.length ? `<div class="meta">${meta.join(" · ")}</div>` : ""}
    ${it.bullets?.length ? ul(it.bullets) : ""}
    ${it.stack ? `<div class="stack"><b>Tech:</b> ${rich(it.stack)}</div>` : ""}
  </div>`;
}

function renderSection(s: z.infer<typeof cv2SectionSchema>) {
  switch (s.type) {
    case "text":
      return `<p class="text">${rich(s.text)}</p>`;
    case "skills":
      return `<ul class="skills">${s.items.map((k) => `<li><b>${rich(k.label)}:</b> ${rich(k.value)}</li>`).join("")}</ul>`;
    case "entries":
      return s.items.map(renderEntry).join("");
    case "list":
      return ul(s.items, s.columns === 2 ? "cols" : "");
  }
}

export function renderCv2Html(cv: Cv2): string {
  const h = cv.header;
  const header = `<header>
    <h1>${esc(h.name)}</h1>
    ${h.headline ? `<div class="headline">${rich(h.headline)}</div>` : ""}
    <div class="contacts">${h.contacts.map((c) => `<span>${link(c.text, c.url)}</span>`).join("")}</div>
    ${h.summary ? `<p class="text" style="margin-top:4pt">${rich(h.summary)}</p>` : ""}
  </header>`;
  const sections = cv.sections.map((s) => `<section><h2>${esc(s.title)}</h2>${renderSection(s)}</section>`).join("");
  return `<!doctype html>
<html lang="${esc(cv.meta.lang)}">
<head>
<meta charset="utf-8">
<title>${esc(h.name)}${h.headline ? `, ${esc(h.headline)}` : ""}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; color: #000 !important; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { background: #fff; }
  a { color: #000; }
  ${CSS}
</style>
</head>
<body>${header}${sections}</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Checker (port of check-cv.mjs)
// ---------------------------------------------------------------------------

export interface CheckRow {
  id: string;
  priority: Requirement["priority"];
  text: string;
  status: "ok" | "fail" | "gap";
  missing: string[];
}

export interface CheckResult {
  pass: boolean;
  covered: number;
  supportable: number;
  gaps: number;
  pages: number | null;
  rows: CheckRow[];
  failures: string[];
  /** Experience/project bullets that carry a number (count, %, time, size). Informational, never a failure. Absent on old reports. */
  quantified?: { withNumber: number; total: number; missing: string[] };
}

/** Every bullet of every entries section, as shown (bold markers stripped). */
export function cvBullets(cv: Cv2): string[] {
  return cv.sections.flatMap((s) => (s.type === "entries" ? s.items.flatMap((it) => it.bullets ?? []) : [])).map((b) => b.replace(/\*\*/g, ""));
}

/** Bullets with at least one figure, and the ones without. */
export function quantifiedBullets(cv: Cv2): NonNullable<CheckResult["quantified"]> {
  const bullets = cvBullets(cv);
  const missing = bullets.filter((b) => !/\d/.test(b));
  return { withNumber: bullets.length - missing.length, total: bullets.length, missing };
}

/**
 * Every requirement not marked "gap" must have ALL its keywords in the CV text
 * (case-insensitive, word-ish boundary), and the constraints must hold.
 */
export function checkCv2(cv: Cv2, spec: RequirementSpec, pages: number | null): CheckResult {
  const strings: string[] = [];
  // Collect every visible string; link targets (url) are not visible text.
  (function walk(v: unknown) {
    if (typeof v === "string") strings.push(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) if (k !== "url") walk(x);
  })({ header: cv.header, sections: cv.sections });
  const text = strings.join("\n").replace(/\*\*/g, "").toLowerCase();

  const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Word-ish boundary so "Go" doesn't match "Google", but "C++"/"Node.js" still work.
  const has = (kw: string) => new RegExp(`(^|[^a-z0-9])${escRe(kw.toLowerCase())}($|[^a-z0-9])`).test(text);

  const failures: string[] = [];
  const rows: CheckRow[] = [];
  let missed = 0;
  for (const r of spec.requirements) {
    if (r.status === "gap") {
      rows.push({ id: r.id, priority: r.priority, text: r.text, status: "gap", missing: [] });
      continue;
    }
    const missing = r.keywords.filter((k) => !has(k));
    if (!r.keywords.length) missing.push("(no keywords listed)");
    if (missing.length) {
      missed++;
      failures.push(`${r.id} "${r.text}" missing: ${missing.join(", ")}`);
    }
    rows.push({ id: r.id, priority: r.priority, text: r.text, status: missing.length ? "fail" : "ok", missing });
  }

  const c = spec.constraints;
  if (c.headline && !(cv.header.headline ?? "").toLowerCase().includes(c.headline.toLowerCase()))
    failures.push(`headline "${cv.header.headline ?? ""}" does not contain "${c.headline}"`);
  if (c.fileName && cv.meta.fileName !== c.fileName) failures.push(`fileName "${cv.meta.fileName}" != "${c.fileName}"`);
  if (c.lang && cv.meta.lang !== c.lang) failures.push(`lang "${cv.meta.lang}" != "${c.lang}"`);
  if (c.maxPages && pages && pages > c.maxPages) failures.push(`${pages} pages > maxPages ${c.maxPages}`);

  const supportable = spec.requirements.filter((r) => r.status !== "gap").length;
  return {
    pass: failures.length === 0,
    covered: supportable - missed,
    supportable,
    gaps: spec.requirements.length - supportable,
    pages,
    rows,
    failures,
    quantified: quantifiedBullets(cv),
  };
}

/** A failure in the user's words. The stored text stays as it is: the AI reads it when it fixes the CV. */
export function failureText(failure: string): string {
  const [, , requirement, missing] = /^(\S+) "([\s\S]*)" missing: (.*)$/.exec(failure) ?? [];
  if (missing) return `"${requirement}" belum kejawab. Yang belum ada di CV: ${missing.replace("(no keywords listed)", "kata kuncinya nggak disebut")}`;
  const pages = /^(\d+) pages > maxPages (\d+)$/.exec(failure);
  if (pages) return `CV-nya ${pages[1]} halaman, maksimal ${pages[2]}`;
  const other = /^(headline|fileName|lang) "([\s\S]*?)" (?:!=|does not contain) "([\s\S]*)"$/.exec(failure);
  if (!other) return failure;
  const what = { headline: "Judul", fileName: "Nama file", lang: "Bahasa" }[other[1]];
  return `${what} CV-nya "${other[2]}", harusnya "${other[3]}"`;
}

// ---------------------------------------------------------------------------
// Report stored in documents.changes_json for CV2 documents
// ---------------------------------------------------------------------------

export interface Cv2Report {
  v: 2;
  base: string;
  changes: string[];
  spec: RequirementSpec;
  check: CheckResult | null;
  revisions: number;
}

const strings = z.array(z.unknown()).catch([]).transform((xs) => xs.filter((x): x is string => typeof x === "string"));
/** A stored report may be old or cut off: missing parts become empty, so the page still opens. */
const storedReportSchema = z.object({
  v: z.literal(2),
  base: z.string().catch(""),
  changes: strings,
  spec: requirementSpecSchema.catch({ role: "", company: "", constraints: {}, requirements: [] }),
  check: z
    .looseObject({ pass: z.boolean(), covered: z.number(), supportable: z.number(), gaps: z.number(), rows: z.array(z.looseObject({ id: z.string(), missing: strings })), failures: strings })
    .nullable()
    .catch(null),
  revisions: z.number().catch(0),
});

export function readCv2Report(changesJson: string | null | undefined): Cv2Report | null {
  if (!changesJson) return null;
  try {
    const parsed = storedReportSchema.safeParse(JSON.parse(changesJson));
    return parsed.success ? (parsed.data as Cv2Report) : null;
  } catch {
    return null;
  }
}

/** Change list for any CV document: legacy rows store string[], CV2 rows store a report. */
export function docChanges(changesJson: string | null | undefined): string[] {
  const report = readCv2Report(changesJson);
  if (report) return report.changes;
  try {
    const v = JSON.parse(changesJson ?? "null");
    return strings.parse(v);
  } catch {
    return [];
  }
}
