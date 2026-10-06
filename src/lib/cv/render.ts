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
    summary: "Summary",
    experience: "Experience",
    projects: "Projects",
    education: "Education",
    skills: "Skills",
    certifications: "Certifications",
    languages: "Languages",
    achievements: "Achievements",
  },
  id: {
    summary: "Ringkasan",
    experience: "Pengalaman Kerja",
    projects: "Proyek",
    education: "Pendidikan",
    skills: "Keahlian",
    certifications: "Sertifikasi",
    languages: "Bahasa",
    achievements: "Pencapaian",
  },
};

export function renderCvHtml(cv: Cv, lang: "en" | "id" = "en"): string {
  const h = HEADINGS[lang];
  const contact = [
    cv.contact.location,
    cv.contact.phone,
    cv.contact.email && `<a href="mailto:${esc(cv.contact.email)}">${esc(cv.contact.email)}</a>`,
    ...cv.contact.links.map((l) => `<a href="${esc(l.url)}">${esc(l.label || l.url.replace(/^https?:\/\//, ""))}</a>`),
  ]
    .filter(Boolean)
    .map((c) => (c!.startsWith("<a") ? c : esc(c!)))
    .join(" &nbsp;·&nbsp; ");

  const section = (title: string, body: string) => (body.trim() ? `<section><h2>${title}</h2>${body}</section>` : "");
  const bullets = (items: string[]) => (items.length ? `<ul>${items.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : "");
  const dates = (a: string, b: string) => [a, b].filter(Boolean).map(esc).join(" – ");

  const experience = cv.experience
    .map(
      (e) => `<div class="item">
        <div class="row"><strong>${esc(e.title)}</strong><span>${dates(e.start, e.end)}</span></div>
        <div class="row sub"><span>${esc(e.company)}</span><span>${esc(e.location)}</span></div>
        ${bullets(e.bullets)}
        ${e.tech.length ? `<div class="tech">${e.tech.map(esc).join(" · ")}</div>` : ""}
      </div>`,
    )
    .join("");

  const projects = cv.projects
    .map(
      (p) => `<div class="item">
        <div class="row"><strong>${esc(p.name)}</strong>${p.url ? `<a href="${esc(p.url)}">${esc(p.url.replace(/^https?:\/\//, ""))}</a>` : ""}</div>
        ${p.description ? `<p>${esc(p.description)}</p>` : ""}
        ${bullets(p.bullets)}
        ${p.tech.length ? `<div class="tech">${p.tech.map(esc).join(" · ")}</div>` : ""}
      </div>`,
    )
    .join("");

  const education = cv.education
    .map(
      (e) => `<div class="item">
        <div class="row"><strong>${esc([e.degree, e.field].filter(Boolean).join(", ") || e.school)}</strong><span>${dates(e.start, e.end)}</span></div>
        ${e.degree || e.field ? `<div class="row sub"><span>${esc(e.school)}</span></div>` : ""}
        ${bullets(e.details)}
      </div>`,
    )
    .join("");

  const skills = cv.skills.map((s) => `<p><strong>${esc(s.category)}:</strong> ${s.items.map(esc).join(", ")}</p>`).join("");

  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${esc(cv.name)} — CV</title>
<style>
  @page { size: A4; margin: 14mm 15mm; }
  * { box-sizing: border-box; }
  body { font-family: "Helvetica Neue", Arial, sans-serif; color: #1a1a1a; font-size: 10pt; line-height: 1.38; margin: 0; }
  .page { max-width: 780px; margin: 0 auto; }
  header { border-bottom: 1.5px solid #1a1a1a; padding-bottom: 8px; margin-bottom: 10px; }
  h1 { font-size: 20pt; margin: 0; letter-spacing: 0.2px; }
  .headline { font-size: 11pt; color: #333; margin-top: 2px; }
  .contact { font-size: 9pt; color: #444; margin-top: 5px; }
  a { color: inherit; text-decoration: none; }
  h2 { font-size: 10.5pt; text-transform: uppercase; letter-spacing: 1px; margin: 12px 0 5px; border-bottom: 0.5px solid #bbb; padding-bottom: 2px; }
  .item { margin-bottom: 8px; break-inside: avoid; }
  .row { display: flex; justify-content: space-between; gap: 12px; }
  .row span { white-space: nowrap; color: #444; font-size: 9.5pt; }
  .sub { color: #333; font-style: italic; }
  .sub span:first-child { font-style: italic; color: #333; }
  ul { margin: 3px 0 0; padding-left: 16px; }
  li { margin: 1.5px 0; }
  p { margin: 2px 0; }
  .tech { font-size: 8.8pt; color: #555; margin-top: 2px; }
</style></head><body><div class="page">
<header>
  <h1>${esc(cv.name)}</h1>
  ${cv.headline ? `<div class="headline">${esc(cv.headline)}</div>` : ""}
  <div class="contact">${contact}</div>
</header>
${section(h.summary, cv.summary ? `<p>${esc(cv.summary)}</p>` : "")}
${section(h.experience, experience)}
${section(h.projects, projects)}
${section(h.skills, skills)}
${section(h.education, education)}
${section(h.certifications, bullets(cv.certifications))}
${section(h.achievements, bullets(cv.achievements))}
${section(h.languages, cv.languages.length ? `<p>${cv.languages.map(esc).join(", ")}</p>` : "")}
</div></body></html>`;
}

export function renderCoverLetterHtml(text: string, name: string): string {
  const paras = text
    .split(/\n{2,}/)
    .map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(name)} — Cover Letter</title>
<style>@page { size: A4; margin: 22mm 22mm; } body { font-family: "Helvetica Neue", Arial, sans-serif; font-size: 11pt; line-height: 1.55; color: #1a1a1a; } p { margin: 0 0 12px; }</style>
</head><body>${paras}</body></html>`;
}
