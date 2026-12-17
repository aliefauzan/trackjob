#!/usr/bin/env node
// Build a two-page CV from a JSON spec and a master data file. No npm dependencies.
//
//   node tools/cv-builder/cv_build.js <spec.json>            write HTML + PDF, print the checks
//   node tools/cv-builder/cv_build.js <spec.json> --no-pdf   write HTML only
//   node tools/cv-builder/cv_build.js bank                   list the bullet keys you can use
//
// Master data: master_data.json when it exists, otherwise master_data.example.json.
// Output: out/<key>.html and out/<key>.pdf, then one JSON object {html, pdf, pdfPages, warnings}.
// Exit code: 0 = no warnings, 2 = warnings, 1 = error.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(DIR, "out");
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const SECTIONS = ["education", "experience", "projects", "awards", "skills"];
const TITLES = { education: "Education", experience: "Experience", projects: "Projects", awards: "Awards & Certifications", skills: "Skills" };
const MAX = { pages: 2, projects: 5, projectBullets: 3, minProjectBullets: 2, experienceBullets: 3, bulletChars: 120 };

function fail(message) {
  console.error("ERROR: " + message);
  process.exit(1);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    return fail(`cannot read ${file}: ${error.message}`);
  }
}

export function loadMaster() {
  const own = path.join(DIR, "master_data.json");
  const file = fs.existsSync(own) ? own : path.join(DIR, "master_data.example.json");
  return { file, data: readJson(file) };
}

const plain = (text) => String(text).replace(/\*\*/g, "");

// ---------- HTML (inline styles only, so that a paste into Google Docs keeps the format) ----------

const esc = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const FF = "font-family:Arial";
const F = `${FF};font-size:9pt`;
const P = "margin:0;padding:0;line-height:1.15;";
const BOLD = "font-weight:700;font-style:normal";
const ITALIC = "font-weight:400;font-style:italic";
// Plain text always has an explicit normal weight and style.
// Without it, pasted text takes the format at the cursor in Google Docs.
const NORMAL = "font-weight:400;font-style:normal";

const span = (text, style = NORMAL) => `<span style="${F};${style}">${esc(text)}</span>`;
const link = (label, url) => `<a href="${esc(url)}" style="color:#1155cc;text-decoration:underline;${F};${NORMAL}">${esc(label)}</a>`;
const links = (list) => (list || []).map((item) => link(item.label, item.url)).join(span(" | "));
// "**text**" in a bullet becomes bold.
const rich = (text) => String(text).split("**").map((part, i) => (part ? span(part, i % 2 ? BOLD : NORMAL) : "")).join("");
const heading = (text) => `<p style="${P}border-bottom:0.75pt solid #000000;padding-bottom:1pt;margin-top:6pt;margin-bottom:2pt"><span style="${FF};font-size:12pt;${BOLD}">${esc(text)}</span></p>`;
const cell = (html, width, right) => `<td style="padding:0;border:none;vertical-align:top;width:${width}pt${right ? ";text-align:right" : ""}"><p style="${P}${right ? "text-align:right" : ""}">${html}</p></td>`;
const row = (left, right) => `<tr>${cell(left, 380, false)}${cell(right, 150, true)}</tr>`;
const table = (rows, top = 5) => `<table style="border-collapse:collapse;border:none;width:530pt;margin-top:${top}pt"><colgroup><col style="width:380pt"><col style="width:150pt"></colgroup><tbody>${rows.join("")}</tbody></table>`;
const bullets = (list) => (list.length ? `<ul style="margin:0;padding-left:18pt">${list.map((text) => `<li style="${P}${F};${NORMAL};padding-top:1pt">${rich(text)}</li>`).join("")}</ul>` : "");
const tech = (text) => (text ? `<p style="${P}padding-top:1.5pt">${span("Technologies: " + text, ITALIC)}</p>` : "");

function pick(spec, master, section) {
  const chosen = spec[section] || {};
  return Object.entries(chosen).map(([id, keys]) => {
    const entry = (master[section] || []).find((item) => item.id === id);
    if (!entry) fail(`${section} "${id}" is not in the master data. Ids: ${(master[section] || []).map((item) => item.id).join(", ")}`);
    return { entry, bullets: keys.map((key) => master.bullets[key]).filter(Boolean) };
  });
}

const render = {
  education(spec, master) {
    return pick(spec, master, "education").map(({ entry, bullets: list }) =>
      table([row(span(entry.school, BOLD), span(entry.place, BOLD)), row(span(entry.degree, ITALIC), span(entry.date))]) +
      (entry.lines || []).map((line) => `<p style="${P}padding-top:1pt">${span(line.label + ": ", BOLD)}${span(line.text)}</p>`).join("") +
      bullets(list)).join("");
  },
  experience(spec, master) {
    return pick(spec, master, "experience").map(({ entry, bullets: list }) =>
      table([row(span(entry.org, BOLD), span(entry.place, BOLD)), row(span(entry.role, ITALIC), span(entry.date))]) + bullets(list) + tech(entry.tech)).join("");
  },
  projects(spec, master) {
    return pick(spec, master, "projects").map(({ entry, bullets: list }) =>
      table([row(span(entry.name, BOLD) + (entry.links && entry.links.length ? span("  ") + links(entry.links) : ""), span(entry.date, BOLD)), row(span(entry.role, ITALIC), span(entry.status || "", ITALIC))]) +
      bullets(list) + tech(entry.tech)).join("");
  },
  awards(spec, master) {
    const list = spec.awards ? (master.awards || []).filter((award) => spec.awards.includes(award.id)) : master.awards || [];
    return list.length ? table(list.map((award) => row(span(award.title, BOLD) + span(" – " + award.detail), span(award.year))), 2) : "";
  },
  skills(spec, master) {
    const ids = spec.skills || Object.keys(master.skills || {});
    return ids.map((id) => {
      const skill = (master.skills || {})[id];
      if (!skill) fail(`skill "${id}" is not in the master data. Ids: ${Object.keys(master.skills || {}).join(", ")}`);
      return `<p style="${P}padding-top:1.5pt">${span(skill.label + ": ", BOLD)}${span(skill.text)}</p>`;
    }).join("");
  },
};

export function build(spec, master) {
  const h = master.header;
  let html = '<meta charset="utf-8"><div>';
  html += `<p style="${P}text-align:center"><span style="${FF};font-size:16pt;${BOLD}">${esc(h.name)}</span></p>`;
  const headline = spec.headline && ((master.headlines || {})[spec.headline] || spec.headline);
  if (headline) html += `<p style="${P}text-align:center;padding-top:1pt">${span(headline, BOLD)}</p>`;
  // One contact row: plain location and phone, then short labels that carry the links.
  const contact = [h.location && span(h.location), h.phone && span(h.phone), h.email && link(h.email, "mailto:" + h.email), ...(h.links || []).map((item) => link(item.label, item.url))].filter(Boolean);
  html += `<p style="${P}text-align:center;padding-top:2pt">${contact.join(span(" • "))}</p>`;
  for (const section of spec.sections || SECTIONS) {
    if (!render[section]) fail(`section "${section}" is unknown. Sections: ${SECTIONS.join(", ")}`);
    const body = render[section](spec, master);
    if (body) html += heading((spec.titles || {})[section] || TITLES[section]) + body;
  }
  return html + "</div>";
}

// ---------- Checks ----------

export function check(spec, master) {
  const warnings = [];
  const projects = Object.entries(spec.projects || {});
  if (projects.length > MAX.projects) warnings.push(`${projects.length} projects (max ${MAX.projects})`);
  for (const [id, keys] of projects) {
    if (keys.length < MAX.minProjectBullets || keys.length > MAX.projectBullets) warnings.push(`project ${id}: ${keys.length} bullets (use 2-3, or remove the project)`);
  }
  for (const section of ["experience", "education"]) {
    for (const [id, keys] of Object.entries(spec[section] || {})) {
      if (keys.length > MAX.experienceBullets) warnings.push(`${section} ${id}: ${keys.length} bullets (max ${MAX.experienceBullets})`);
    }
  }
  const seen = new Set();
  for (const section of ["education", "experience", "projects"]) {
    for (const key of Object.values(spec[section] || {}).flat()) {
      if (seen.has(key)) warnings.push(`bullet ${key} is used twice`);
      seen.add(key);
      const text = (master.bullets || {})[key];
      if (!text) {
        warnings.push(`bullet ${key} is not in the master data (run: cv_build.js bank)`);
        continue;
      }
      const length = plain(text).length;
      if (length > MAX.bulletChars) warnings.push(`bullet ${key}: ${length} characters (max ${MAX.bulletChars})`);
    }
  }
  return warnings;
}

// Count page objects in the PDF. "/Type /Pages" is the page tree, not a page.
export function pdfPages(file) {
  return (fs.readFileSync(file, "latin1").match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
}

function printPdf(html, key, pdfFile) {
  const page = path.join(OUT, `.print_${key}.html`);
  fs.writeFileSync(page, `<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4;margin:1.27cm 1.1cm}body{margin:0}</style></head><body>${html}</body></html>`);
  try {
    execFileSync(CHROME, ["--headless", "--disable-gpu", "--no-pdf-header-footer", `--print-to-pdf=${pdfFile}`, pathToFileURL(page).href], { stdio: "ignore", timeout: 90000 });
  } finally {
    fs.rmSync(page, { force: true });
  }
}

function bank(master, file) {
  console.log(`Master data: ${file}\n`);
  for (const [key, text] of Object.entries(master.bullets || {})) console.log(`${key.padEnd(24)} ${plain(text)}`);
  console.log("\nHeadlines:  " + Object.keys(master.headlines || {}).join(" | "));
  for (const section of ["education", "experience", "projects", "awards"]) console.log(`${(section + ":").padEnd(11)} ` + (master[section] || []).map((item) => item.id).join(" | "));
  console.log("skills:     " + Object.keys(master.skills || {}).join(" | "));
}

function main() {
  const arg = process.argv[2];
  const { file, data: master } = loadMaster();
  if (arg === "bank") return bank(master, file);
  if (!arg || arg.startsWith("--")) fail("usage: node cv_build.js <spec.json> [--no-pdf] | bank");
  const spec = readJson(arg);
  if (!spec.key || !/^[\w-]+$/.test(spec.key)) fail('the spec needs a "key" (letters, digits, "_" or "-"). It is the file name.');

  fs.mkdirSync(OUT, { recursive: true });
  const html = build(spec, master);
  const htmlFile = path.join(OUT, `${spec.key}.html`);
  fs.writeFileSync(htmlFile, html);

  const warnings = check(spec, master);
  const result = { key: spec.key, master: file, html: htmlFile, htmlLength: html.length, pdf: null, pdfPages: null, warnings };
  if (!process.argv.includes("--no-pdf")) {
    if (!fs.existsSync(CHROME)) {
      warnings.push(`PDF skipped: Google Chrome not found at ${CHROME} (set CHROME_PATH, or use --no-pdf)`);
    } else {
      const pdfFile = path.join(OUT, `${spec.key}.pdf`);
      try {
        printPdf(html, spec.key, pdfFile);
        result.pdf = pdfFile;
        result.pdfPages = pdfPages(pdfFile);
        if (result.pdfPages > MAX.pages) warnings.push(`PDF is ${result.pdfPages} pages (max ${MAX.pages}): remove bullets`);
      } catch (error) {
        warnings.push("PDF not written: " + String(error.message).split("\n")[0]);
      }
    }
  }
  console.log(JSON.stringify(result, null, 2));
  if (warnings.length) process.exitCode = 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
