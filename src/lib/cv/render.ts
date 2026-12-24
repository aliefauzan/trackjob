import { safeHref } from "./safe-href";
import type { Cv } from "../types";

/**
 * ATS-friendly CV: single column, real text (no images/tables for layout),
 * standard section headings. Rendered to PDF with Playwright in the worker,
 * and previewed as-is in the dashboard.
 */

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const HEADINGS = {
  en: {
    experience: "Work Experiences",
    projects: "Selected Projects",
    education: "Education",
    skills: "Technical Skills",
    certifications: "Certifications",
    languages: "Languages",
    achievements: "Achievements",
    technologies: "Technologies",
  },
  id: {
    experience: "Pengalaman Kerja",
    projects: "Proyek Pilihan",
    education: "Pendidikan",
    skills: "Keahlian Teknis",
    certifications: "Sertifikasi",
    languages: "Bahasa",
    achievements: "Pencapaian",
    technologies: "Teknologi",
  },
};

/** Language of the headings of a master-CV document: the preview and the PDF must agree. */
export const cvLanguage = (setting: "auto" | "en" | "id", posting: "en" | "id" | undefined): "en" | "id" => (setting === "auto" ? (posting ?? "en") : setting);

/** "Label: rest" / "Title – rest" → bold label, plain rest. */
function leadBold(text: string): string {
  const m = /^(.{2,80}?)(:\s|\s[–—-]\s)([\s\S]+)$/.exec(text);
  if (!m) return esc(text);
  return m[2].startsWith(":") ? `<b>${esc(m[1])}:</b> ${esc(m[3])}` : `<b>${esc(m[1])}</b>${esc(m[2])}${esc(m[3])}`;
}

/**
 * Same look as the Google Docs CV: Arial 9pt, 16pt bold name, contact line with
 * grey "|" separators, 12pt section headings with a rule, two-column rows
 * (bold org + grey location, italic role + dates). Single column, real text, ATS-safe.
 */
export function renderCvHtml(cv: Cv, lang: "en" | "id" = "en"): string {
  const h = HEADINGS[lang];
  const link = (url: string, label: string) => {
    const href = safeHref(url);
    return href ? `<a href="${esc(href)}">${esc(label)}</a>` : esc(label);
  };
  const contact = [
    cv.contact.location && esc(cv.contact.location),
    cv.contact.phone && esc(cv.contact.phone),
    cv.contact.email && link(`mailto:${cv.contact.email}`, cv.contact.email),
    ...cv.contact.links.map((l) => link(l.url, l.label || l.url.replace(/^https?:\/\//, ""))),
  ]
    .filter(Boolean)
    .join('<span class="sep"> | </span>');

  const section = (title: string, body: string) => (body.trim() ? `<section><h2>${title}</h2>${body}</section>` : "");
  const bullets = (items: string[], bold = false) =>
    items.length ? `<ul>${items.map((b) => `<li>${bold ? leadBold(b) : esc(b)}</li>`).join("")}</ul>` : "";
  const dates = (a: string, b: string) => [a, b].filter(Boolean).map(esc).join(" - ");
  const row = (left: string, right: string, cls: string) =>
    `<div class="row ${cls}"><span>${left}</span>${right ? `<span>${right}</span>` : ""}</div>`;
  const tech = (items: string[]) => (items.length ? `<p class="tech"><b>${h.technologies}:</b> ${items.map(esc).join(", ")}</p>` : "");

  const experience = cv.experience
    .map(
      (e) => `<div class="item">
        ${row(esc(e.company), esc(e.location), "org")}
        ${row(esc(e.title), dates(e.start, e.end), "role")}
        ${bullets(e.bullets)}
        ${tech(e.tech)}
      </div>`,
    )
    .join("");

  const education = cv.education
    .map(
      (e) => `<div class="item">
        ${row(esc(e.school), esc(e.location), "org")}
        ${row(esc([e.degree, e.field].filter(Boolean).join(", ")), dates(e.start, e.end), "role")}
        ${e.details.map((d) => `<p>${leadBold(d)}</p>`).join("")}
      </div>`,
    )
    .join("");

  const projects = cv.projects.length
    ? `<ul class="projects">${cv.projects
        .map((p) => {
          const m = /^(.*?)\s*\((\d{4})\)$/.exec(p.name);
          const name = m ? m[1] : p.name;
          const head = `<b>${esc(name)}</b>${p.url && safeHref(p.url) ? ` <a class="check" href="${esc(safeHref(p.url)!)}">✔</a>` : ""}${m ? ` (${m[2]})` : ""}`;
          return `<li>${head}${p.description ? `<br>${esc(p.description)}` : ""}${bullets(p.bullets)}${p.tech.length && !p.description && !p.bullets.length ? `<br>${p.tech.map(esc).join(", ")}` : ""}</li>`;
        })
        .join("")}</ul>`
    : "";

  const skills = cv.skills.length
    ? `<ul>${cv.skills.map((s) => `<li><b>${esc(s.category)}:</b> ${s.items.map(esc).join(", ")}</li>`).join("")}</ul>`
    : "";

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${esc(cv.name)} — CV</title>
<style>
  @page { size: A4; margin: 11mm 11.5mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, "Helvetica Neue", Helvetica, sans-serif; color: #000; font-size: 9pt; line-height: 1.15; margin: 0; }
  h1 { font-size: 16pt; font-weight: 700; margin: 0; text-transform: uppercase; }
  .headline { font-size: 9pt; margin-top: 1pt; }
  .contact { font-size: 9pt; padding-top: 2.5pt; }
  .sep { color: #808080; }
  a { color: #0657a9; text-decoration: underline; }
  a.check { text-decoration: none; }
  .summary { text-align: justify; padding-top: 2.5pt; margin: 0; }
  section { margin-top: 7pt; }
  h2 { font-size: 12pt; font-weight: 700; margin: 0 0 3pt; padding-bottom: 1pt; border-bottom: 1pt solid #000; break-after: avoid; }
  h2 + * { break-before: avoid; }
  li, .row, .tech { break-inside: avoid; }
  /* A project with many points is longer than what is left of a page: break between its points. */
  ul.projects > li { break-inside: auto; }
  .item { margin-top: 5pt; }
  .row { display: flex; justify-content: space-between; gap: 12pt; }
  .row span:last-child { white-space: nowrap; text-align: right; }
  .org span:first-child { font-weight: 700; }
  .org span:last-child { font-weight: 700; color: #808080; }
  .role span:first-child { font-weight: 700; font-style: italic; }
  ul { margin: 0; padding-left: 18pt; }
  li { padding-top: 1.5pt; }
  ul.projects > li { padding-top: 2pt; }
  p { margin: 0; padding-top: 1.5pt; }
  .tech { margin-left: 10pt; }
</style></head><body>
<header>
  <h1>${esc(cv.name)}</h1>
  ${cv.headline ? `<div class="headline">${esc(cv.headline)}</div>` : ""}
  <div class="contact">${contact}</div>
  ${cv.summary ? `<p class="summary">${esc(cv.summary)}</p>` : ""}
</header>
${section(h.experience, experience)}
${section(h.education, education)}
${section(h.projects, projects)}
${section(h.skills, skills)}
${section(h.achievements, bullets(cv.achievements, true))}
${section(h.certifications, bullets(cv.certifications, true))}
${section(h.languages, cv.languages.length ? `<p>${cv.languages.map(esc).join(", ")}</p>` : "")}
</body></html>`;
}

export function renderCoverLetterHtml(text: string, name: string): string {
  const paras = text
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)} — Cover Letter</title>
<style>@page { size: A4; margin: 22mm 22mm; } body { font-family: Arial, "Helvetica Neue", sans-serif; font-size: 11pt; line-height: 1.55; color: #1a1a1a; } p { margin: 0 0 12px; }</style>
</head><body>${paras}</body></html>`;
}
