import { docLink, type DocHome } from "./doc-home";
import { fullLink } from "./safe-href";
import fs from "node:fs";
import vm from "node:vm";
import type { ApplicantConfig } from "../config";
import { requireThisComputer } from "../this-computer";
import { cvSchema, type Cv } from "../types";

/**
 * A CV Google Doc can be built from one data file, cv_master_data.js: its
 * "CV - Master (General) v2" tab is that file rendered. Syncing from the same file keeps
 * TrackJob's master CV identical to the Doc, so tailored CVs only use verified bullets.
 */

type Link = [label: string, url?: string];
type Extra = [prefix: string, text: string, links?: Link[]];
type Education = [school: string, location: string, degree: string, date: string, extras: Extra[], bullets: string[], tech?: string];
type Experience = [company: string, location: string, title: string, dates: string, bullets: string[], tech?: string];
type Project = [name: string, links: Link[], dates: string, role: string, status: string, bullets: string[], tech?: string];
type Award = [title: string, detail: string, year: string];
type Skill = [category: string, items: string];

export type MasterData = {
  name: string;
  contact: Link[];
  education: Education[];
  experience: Experience[];
  projects: Project[];
  awards: Award[];
  skills: Skill[];
};

export const CV_MASTER_DATA_PATH = process.env.CV_MASTER_DATA_PATH ?? "";

/**
 * A job's CV link: a full Google Docs URL, or just a tab id ("t.ur9lqrsawbby") of the CV Doc.
 * Returns null for anything else, so only Google Docs links are stored and rendered.
 */
export function normalizeCvDocUrl(input: string, home: DocHome | null = null): string | null {
  const v = input.trim();
  if (/^t\.[\w-]+$/.test(v)) return docLink(home, v) || null;
  try {
    const u = new URL(fullLink(v));
    return u.protocol === "https:" && u.hostname === "docs.google.com" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Load the CommonJS data file without a bundler: it only builds an object literal. */
export function loadMasterData(file = CV_MASTER_DATA_PATH): MasterData {
  if (!file) throw new Error("CV_MASTER_DATA_PATH is not set. Point it at cv_master_data.js in .env.local.");
  if (!fs.existsSync(file)) throw new Error(`CV data file not found: ${file}`);
  const sandbox = { module: { exports: {} as unknown }, exports: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file, timeout: 1000 });
  const data = sandbox.module.exports as MasterData;
  if (!data || typeof data.name !== "string" || !Array.isArray(data.experience)) {
    throw new Error("cv_master_data.js did not export the expected CV object.");
  }
  return data;
}

/** The file from .env.local. It is the CV of the person who set up this computer, so nobody else gets it. */
export async function ownMasterData(): Promise<MasterData> {
  await requireThisComputer();
  return loadMasterData();
}

/** "JANE MARIE DOE" -> "Jane Marie Doe". */
function titleCase(s: string) {
  return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()) : s;
}

/** "A, B (C, D), E." -> ["A", "B (C, D)", "E"]: commas inside brackets stay. */
export function splitList(s: string | undefined): string[] {
  if (!s) return [];
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s.trim().replace(/\.$/, "")) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if ((ch === "," || ch === ";") && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** "Mar 2026 – Present" -> ["Mar 2026", "Present"]; a single date is the end date. */
function splitDates(s: string): [string, string] {
  // "Mar 2026 – Present", "2024–2025" (no spaces), but not a hyphen inside a word.
  const [a, b] = s.split(/\s+[–—-]\s+|(?<=\d)\s*[–—]\s*(?=\d|[A-Z])/);
  return b ? [a.trim(), b.trim()] : ["", a.trim()];
}

/**
 * Turn the Doc's data file into TrackJob's CV. Fields the Doc has no place for
 * (headline, summary, certifications) are kept from the current CV.
 */
export function cvFromMasterData(d: MasterData, current?: Cv | null): Cv {
  const contact = { email: "", phone: "", location: "", links: [] as { label: string; url: string }[] };
  for (const [text, href] of d.contact) {
    if (href?.startsWith("mailto:") || /@/.test(text)) contact.email = text;
    else if (href) contact.links.push({ label: text, url: href });
    else if (/^\+?[\d\s()-]{7,}$/.test(text)) contact.phone = text;
    else contact.location = text;
  }
  const spoken = d.skills.find(([c]) => /spoken|bahasa/i.test(c));
  return cvSchema.parse({
    name: titleCase(d.name),
    headline: current?.headline ?? "",
    summary: current?.summary ?? "",
    contact,
    experience: d.experience.map(([company, location, title, dates, bullets, tech]) => {
      const [start, end] = splitDates(dates);
      return { company, location, title, start, end, bullets, tech: splitList(tech) };
    }),
    projects: d.projects.map(([name, links, dates, role, status, bullets, tech]) => ({
      name,
      url: links.find(([, url]) => url)?.[1] ?? "",
      description: [role, dates, status].filter(Boolean).join(" · "),
      bullets,
      tech: splitList(tech),
    })),
    education: d.education.map(([school, location, degree, date, extras, bullets]) => {
      const [start, end] = splitDates(date);
      return {
        school,
        location,
        degree,
        start,
        end,
        details: [...extras.map(([prefix, text]) => `${prefix}${text}`.trim()), ...bullets],
      };
    }),
    skills: d.skills.filter((s) => s !== spoken).map(([category, items]) => ({ category, items: splitList(items) })),
    languages: spoken ? splitList(spoken[1]) : (current?.languages ?? []),
    certifications: current?.certifications ?? [],
    achievements: d.awards.map(([title, detail, year]) => `${title} – ${detail} (${year})`),
  });
}

/** Applicant fields the CV can fill. Only blank fields are filled; your own entries stay. */
export function applicantFromCv(cv: Cv, current: ApplicantConfig): ApplicantConfig {
  const link = (re: RegExp) => fullLink(cv.contact.links.find((l) => re.test(l.label) || re.test(l.url))?.url ?? "");
  const fill: Partial<Record<keyof ApplicantConfig, string>> = {
    fullName: cv.name,
    email: cv.contact.email,
    phone: cv.contact.phone,
    city: cv.contact.location.split(",")[0]?.trim() ?? "",
    linkedinUrl: link(/linkedin/i),
    githubUrl: link(/github/i),
    portfolioUrl: link(/portfolio|website/i),
  };
  const next = { ...current };
  for (const [k, v] of Object.entries(fill) as [keyof ApplicantConfig, string][]) {
    if (v && typeof next[k] === "string" && !(next[k] as string).trim()) (next as Record<string, unknown>)[k] = v;
  }
  return next;
}
