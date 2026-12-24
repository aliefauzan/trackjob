import { sourceLabel } from "./config";
import { STAGE_LABEL, type EventRow, type Stage } from "./types";

/**
 * Notes and tags are stored in short English by the scraper, the pipeline and the CLI. These
 * functions say them in the app's own words. Anything they do not know is shown as it is.
 */

type Rule = [RegExp, string | ((m: RegExpMatchArray) => string)];

function translate(raw: string, rules: Rule[]): string {
  for (const [re, out] of rules) {
    const m = raw.match(re);
    if (m) return typeof out === "string" ? out : out(m);
  }
  return raw;
}

const SKIP: Rule[] = [
  [/^title contains "(.+)"/i, (m) => `Judul ada kata ${m[1]}`],
  [/^description contains "(.+)"/i, (m) => `Isinya ada kata ${m[1]}`],
  [/^excluded company "(.+)"/i, (m) => `${m[1]} ada di daftar hindari`],
  [/^seniority "(.+)"/i, (m) => `Levelnya ${m[1]}`],
  [/^asks for ([\d.,]+)\+ years/i, (m) => `Minta ${m[1]} tahun pengalaman`],
  [/^none of the required keywords/i, "Kata kunci wajib nggak ada"],
  [/^posted (?:more than|over) (\d+) days/i, (m) => `Udah lebih dari ${m[1]} hari`],
  [/^remote region "(.+)" excludes you/i, (m) => `Remote khusus ${m[1]}`],
  [/no longer accepting applications/i, "Lokernya udah tutup"],
  [/^posting removed/i, "Iklannya udah dihapus"],
  [/^not remote/i, "Ternyata bukan remote"],
  [/^not reviewed within (\d+) days/i, (m) => `Nggak lo cek selama ${m[1]} hari`],
  [/^Threads: not in Indonesian or English/i, "Bukan bahasa Indonesia atau Inggris"],
  [/^Threads: no tech role named/i, "Nggak nyebut posisinya"],
  [/^(?:Threads: (?:not a hiring post|AI answer)|not a job posting)/i, "Bukan iklan loker"],
  [/^skor rating Claude < (\d+)/i, (m) => `Nilai AI di bawah ${m[1]}%`],
  [/^Skipped manually$/i, "Lo lewati sendiri"],
];

/** Why a job is in Dilewati: `title contains "Senior"` → "Judul ada kata Senior". */
export function skipReason(raw: string | null | undefined): string {
  const text = raw?.trim().replace(/^(?:Re-filter|Expired|Auto-skipped):\s*/i, "");
  return text ? translate(text, SKIP) : "Lo lewati sendiri";
}

const FIT: Rule[] = [
  [/^role: (.+)/, (m) => `Posisi ${m[1]}`],
  [/^junior-friendly$/, "Cocok buat junior"],
  [/^remote$/, "Bisa remote"],
  [/^new this week$/, "Baru diposting minggu ini"],
  [/^not a single job posting$/, "Bukan satu iklan loker"],
  [/^role not in your searches$/, "Posisinya nggak ada di pencarian lo"],
  [/^non-engineering title$/, "Bukan posisi teknis"],
  [/^senior role$/, "Level senior"],
  [/^asks ([\d.,]+)\+ yrs$/, (m) => `Minta ${m[1]} tahun pengalaman`],
  [/^short description$/, "Isi lokernya pendek"],
  [/^job-board re-listing$/, "Dari situs kumpulan loker, bukan perusahaannya"],
  [/^other region only$/, "Remote khusus wilayah lain"],
  [/^onsite abroad/, "Di luar negeri dan harus ke kantor"],
  [/^another language$/, "Iklannya bukan bahasa Indonesia atau Inggris"],
  [/^over a month old$/, "Udah lebih dari sebulan"],
  [/^post date unknown$/, "Tanggal posting nggak ketauan"],
];

/** One tag of the instant estimate (lib/quick-fit.ts). Skill names stay as they are. */
export const fitTag = (tag: string) => translate(tag, FIT);

export interface EventLine {
  text: string;
  /** What went wrong, as the machine said it. Only for failures. */
  error?: string;
}

const EVENT: Rule[] = [
  [/^Found via manual$/i, "Lo tambah sendiri"],
  [/^Found via (.+)$/i, (m) => `Ketemu di ${sourceLabel(m[1])}`],
  [/^(?:Auto-skipped|Re-filter|Expired): ([\s\S]+)$/i, (m) => `Dilewati: ${skipReason(m[1])}`],
  [/^Tailored (?:documents|CV \+ cover letter) generated/i, "CV dan surat jadi"],
  [/^CV built from content library/i, "CV jadi dari portfolio"],
  [/^Interview prep pack ready/i, "Bahan interview jadi"],
  [/^CV linked: ([\s\S]+)$/i, (m) => `CV dipasang: ${m[1]}`],
  [/^Interview scheduled for ([\s\S]+)$/i, (m) => `Jadwal interview: ${m[1]}`],
  [/^Apply assistant: ([\s\S]+)$/i, (m) => `Asisten form: ${m[1]}`],
  [/^New screening questions saved to Answer Bank: ([\s\S]+)$/i, (m) => `Pertanyaan baru masuk ke Jawaban form: ${m[1]}`],
];

const STAGE_EVENT: Rule[] = [
  [/^Match score (\d+)$/i, (m) => `Dinilai AI, ${m[1]}% cocok`],
  [/^Skipped manually$/i, "Lo lewati"],
  [/^Restored$/i, "Lo balikin ke daftar"],
  [/^Applied manually$/i, "Lamaran terkirim"],
  [/^Tailored CV (?:\((?:coverage (\d+)\/(\d+)|not checked).*\) )?\+ cover letter generated$/i, (m) => `CV dan surat jadi${m[1] ? `, ${m[1]} dari ${m[2]} syarat kejawab` : ""}, siap dikirim`],
  [/^Marked applied from the browser extension$/i, "Lamaran terkirim, dicatat dari ekstensi"],
  [/^Closed on LinkedIn/i, "Dilewati: Lokernya udah tutup"],
  [/^(not reviewed within \d+ days)$/i, (m) => `Dilewati: ${skipReason(m[1])}`],
  [/^(?:Re-filter|Expired): ([\s\S]+)$/i, (m) => `Dilewati: ${skipReason(m[1])}`],
];

const FAILED: Rule[] = [
  [/^Scoring failed:/i, "Gagal dinilai AI"],
  [/^Tailoring failed:/i, "Gagal bikin CV"],
];

/** One line of Riwayat. */
export function eventLine(e: Pick<EventRow, "type" | "to_stage" | "message">): EventLine {
  const message = e.message?.trim() ?? "";
  if (e.type === "note") return { text: message };
  if (e.type === "stage") {
    const known = translate(message, STAGE_EVENT);
    if (message && known !== message) return { text: known };
    if (!e.to_stage) return { text: message || "Tahapnya diganti" };
    const moved = `Pindah ke ${STAGE_LABEL[e.to_stage as Stage] ?? e.to_stage}`;
    return { text: message ? `${moved}. ${message}` : moved };
  }
  const failed = FAILED.find(([re]) => re.test(message));
  if (failed) return { text: failed[1] as string, error: message.replace(failed[0], "").trim() };
  return { text: translate(message, EVENT) };
}

const MODE = /\s*\((remote|hybrid|on-?\s?site|see post)\)\s*$/i;
/** A part that says how you work, not where: "on Site", "hybrid", "remote ID". */
const MODE_PART = /^(remote|hybrid|on-?\s?site)(?: ID)?$/i;
const NO_PLACE = /^(see post(ing)?|location not stated|local|abroad)$/i;
const ALMOST_EVERYWHERE = /^almost anywhere$/i;
const EVERYWHERE = /^(worldwide|anywhere( in the world)?|global)$/i;
/** More parts than an address has: a list of the countries that may apply. */
const COUNTRY_LIST = 5;

/**
 * "Jakarta, Jakarta, Indonesia (Remote)" → "Jakarta (remote)", "Bandung · Indonesia · on Site" →
 * "Bandung (di kantor)". null when the board gave no real place.
 */
export function place(raw: string | null | undefined, short = false): string | null {
  let mode: string | undefined;
  const seen = new Set<string>();
  let parts: string[] = [];
  // Boards separate places and work mode with commas or with " · ".
  // Some add the country code once more: "Jakarta, Indonesia | ID".
  for (const piece of (raw ?? "").replace(/\s*\|\s*[A-Z]{2}\s*$/, "").split(/,| · /)) {
    const tail = piece.match(MODE)?.[1];
    if (tail && !/^see/i.test(tail)) mode ??= tail;
    const p = piece.replace(MODE, "").trim();
    const own = p.match(MODE_PART)?.[1];
    if (own) mode ??= own;
    else if (p && !NO_PLACE.test(p) && !seen.has(p.toLowerCase())) parts.push(p);
    seen.add(p.toLowerCase());
  }
  const how = mode && mode.toLowerCase().replace(/on-?\s?site/, "di kantor");
  if (parts.some((p) => ALMOST_EVERYWHERE.test(p))) return how === "remote" ? "Remote, hampir seluruh dunia" : "Hampir seluruh dunia";
  if (parts.some((p) => EVERYWHERE.test(p))) return how === "remote" ? "Remote, seluruh dunia" : "Seluruh dunia";
  if (!parts.length) return how ? how.charAt(0).toUpperCase() + how.slice(1) : null;
  if (short && parts.length >= COUNTRY_LIST) {
    const first = parts.find((p) => p.toLowerCase() === "indonesia") ?? parts[0];
    parts = [`${first} dan ${parts.length - 1} negara lain`];
  }
  if (parts.length > 1) parts = parts.filter((p) => p.toLowerCase() !== "indonesia");
  const where = (short ? parts.slice(0, 1) : parts).join(", ");
  return how && !where.toLowerCase().startsWith(how) ? `${where} (${how})` : where;
}

/** Salary text in Indonesian units: "Rp 5.000.000 – Rp 6.500.000 per month" → "Rp 5–6,5 juta per bulan". */
export function pay(raw: string | null | undefined): string | null {
  const text = raw?.trim();
  if (!text) return null;
  // "Salary/Wage Range or Industry Benchmark: 60000000 - 120000000 IDR Monthly IDR 60000000.00 …"
  const bare = /(?<!\d)(\d{7,9})(?:\.00)?\s*[–-]\s*(\d{7,9})(?:\.00)?\s*IDR\b\s*(month|year|annual)?/i.exec(text);
  if (bare) {
    const [from, to] = [bare[1], bare[2]].map((n) => (Math.round(Number(n) / 10_000) / 100).toLocaleString("id-ID"));
    return `Rp ${from === to ? from : `${from}–${to}`} juta${bare[3] ? ` per ${/^month/i.test(bare[3]) ? "bulan" : "tahun"}` : ""}`;
  }
  return text
    .replace(/(\d)\.00(?!\d)/g, "$1")
    .replace(/^(?:rentang gaji|gaji|(?:salary|pay|compensation)(?: pay)? range|salary|compensation|kompensasi)(?: \(per bulan\))?(?:\s*:\s*|\s+(?=(?:Rp|IDR|USD|\$)))/i, "")
    .replace(/^asked:\s*/i, "Diminta ")
    .replace(/^up to\s+/i, "Sampai ")
    .replace(/\s*(?:\/\s*(?:mo(?:nth(?:ly)?)?|bulan)\b|per month\b)/gi, " per bulan")
    .replace(/\s*(?:\/\s*(?:hr|hour|jam)\b|per hour\b)/gi, " per jam")
    .replace(/\s*(?:\/\s*(?:yr|year|tahun)\b|per (?:year|annum)\b)/gi, " per tahun")
    .replace(/\b(?:IDR|Rp)\.?\s?(\d{1,3})[.,](\d)(\d)0[.,]000(?:[.,]00)?\b/gi, (_, a, b, c) => `Rp ${a}${b === "0" && c === "0" ? "" : `,${b}${c === "0" ? "" : c}`} juta`)
    .replace(/(\d)\.(\d+)(?=\s*(?:[–-]\s*[\d.]+\s*)?jt\b)/g, "$1,$2")
    .replace(/\s*jt\b/gi, " juta")
    .replace(/juta(?: per (?:bulan|tahun|jam))?\s*(?:[–-]|to|sampai)\s*(?=(?:Rp\s?)?\d)/gi, "juta–")
    .replace(/juta–(\d{1,3})[.,](\d)(\d)0[.,]000/g, (_, a, b, c) => `juta–Rp ${a}${b === "0" && c === "0" ? "" : `,${b}${c === "0" ? "" : c}`} juta`)
    .replace(/Rp\s?([\d,]+) juta–Rp\s?([\d,]+) juta/g, "Rp $1–$2 juta")
    .replace(/^(.*\d) per (bulan|jam|tahun)(\s*[–-].*) per \2$/, "$1$3 per $2")
    // "Rp 3-3 juta": one figure typed as a range.
    .replace(/(?<![\d.,])(\d[\d.,]*)\s?[–-]\s?\1(?![\d.,])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** "Full time" → "Full-time", "Contract/Temp" → "Kontrak". Boards all spell these differently. */
export function jobType(raw: string | null | undefined): string | null {
  const t = raw?.trim();
  if (!t) return null;
  if (/intern|magang/i.test(t)) return "Magang";
  if (/contract|kontrak|temp/i.test(t)) return /freelance/i.test(t) ? "Freelance, kontrak" : "Kontrak";
  if (/part[\s_-]?time/i.test(t)) return "Part-time";
  if (/full[\s_-]?time|permanent/i.test(t)) return "Full-time";
  if (/freelance/i.test(t)) return "Freelance";
  if (/casual|vacation/i.test(t)) return "Kerja lepas";
  if (/volunteer/i.test(t)) return "Sukarela";
  if (/^other$/i.test(t)) return null;
  return t;
}

const LEVEL: Rule[] = [
  [/^not applicable$/i, ""],
  [/^entry/i, "Pemula"],
  [/^associate$/i, "Junior"],
  [/^mid-senior/i, "Menengah ke senior"],
  [/^internship$/i, "Magang"],
  [/^director$/i, "Direktur"],
  [/^executive$/i, "Eksekutif"],
];

export const jobLevel = (raw: string | null | undefined) => (raw?.trim() ? translate(raw.trim(), LEVEL) || null : null);

/** What an assistant writes after "user" when it means the reader. A bare "user" can also be the hiring manager. */
const USER_DOES = /\b(user)(?=:| (?:klik|submit|buka|cek|login|set|kirim|isi|pilih|putuskan|sendiri)\b)/gi;

/** The next-step note as the user reads it: the default sentences in Indonesian, and "User klik" as "Lo klik". */
export const noteText = (raw: string | null | undefined) =>
  raw?.trim()
    ? raw.trim()
        .replace(/^Follow up if there is no reply$/i, "Follow-up kalau belum ada balasan")
        .replace(/^Waiting for reply$/i, "Nunggu balasan")
        .replace(/^Salary asked: /gm, "Gaji yang lo isi di form: ")
        .replace(USER_DOES, (u) => (u[0] === "U" ? "Lo" : "lo"))
    : null;

const MESSAGE: Record<string, string> = { follow_up: "Tanya hasil", thank_you: "Terima kasih", outreach: "Kenalan", negotiation: "Nego gaji" };
/** The four messages the AI can write (lib/llm/prompts.ts MESSAGE_KINDS), as the user sees them. */
export const messageKind = (kind: string) => MESSAGE[kind] ?? kind;

/** Stored titles look like "follow up: Backend Engineer application". */
export function messageTitle(raw: string | null | undefined): { title: string; subject: string | null } {
  const text = raw?.trim() ?? "";
  const at = text.indexOf(": ");
  const head = at < 0 ? text : text.slice(0, at);
  const subject = at < 0 ? null : text.slice(at + 2);
  if (/^application email$/i.test(head)) return { title: "Email lamaran", subject };
  const kind = MESSAGE[head.replace(/ /g, "_")];
  return kind ? { title: kind, subject } : { title: text || "Pesan", subject: null };
}

/** Where a job was found, as the sources write it: "Backend Engineer @ Indonesia · past 24h", "Added by hand · note". */
export function foundVia(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  return raw.trim()
    .replace(/^Added by hand\b/, "Ditambah sendiri")
    .replace(/ @ /, " di ")
    .replace(/ · past (\d+)h$/, ", $1 jam terakhir")
    .replace(/ · signed in$/, ", pakai login lo");
}
