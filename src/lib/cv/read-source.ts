import fs from "node:fs";
import zlib from "node:zlib";
import { fullLink } from "./safe-href";

/**
 * Read a CV from where people actually keep it: a public Google Docs link,
 * a Word file, or a plain text file. PDFs are read by `importCv` itself.
 */

export type CvSourceKind = "gdoc" | "docx" | "text" | "pdf";

/** What kind of CV source this is, from a link or a file name. Null when it is not supported. */
export function cvSourceKind(input: string): CvSourceKind | null {
  const v = input.trim();
  if (googleDocExportUrl(v)) return "gdoc";
  if (/^https?:\/\//i.test(v)) return null;
  if (/\.pdf$/i.test(v)) return "pdf";
  if (/\.docx$/i.test(v)) return "docx";
  if (/\.(txt|md)$/i.test(v)) return "text";
  return null;
}

/**
 * The plain-text export address of a Google Docs link, or null when the link is not a Google Doc.
 * A link to one tab (`?tab=t.abc`) exports only that tab.
 */
export function googleDocExportUrl(link: string): string | null {
  let u: URL;
  try {
    u = new URL(fullLink(link));
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.hostname !== "docs.google.com") return null;
  const id = u.pathname.match(/^\/document\/d\/([\w-]{20,})/)?.[1];
  if (!id) return null;
  const tab = u.searchParams.get("tab") ?? u.hash.match(/[#&]tab=([\w.-]+)/)?.[1] ?? "";
  return `https://docs.google.com/document/d/${id}/export?format=txt${/^t\.[\w-]+$/.test(tab) ? `&tab=${tab}` : ""}`;
}

/** A CV is a few pages. A longer export is almost always a whole Doc with many tabs. */
const MAX_CV_CHARS = 60_000;

/** Download the text of a Google Doc that is shared as "Anyone with the link". */
export async function fetchGoogleDocText(link: string): Promise<string> {
  const url = googleDocExportUrl(link);
  if (!url) throw new Error("Itu bukan link Google Docs. Buka dokumennya, lalu salin alamatnya dari browser.");
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(30_000) }).catch(() => {
    throw new Error("Google Docs nggak bisa dihubungi. Cek internet lo, lalu coba lagi.");
  });
  const host = new URL(res.url).hostname;
  const google = host === "docs.google.com" || host.endsWith(".googleusercontent.com");
  if (!res.ok || !google || !(res.headers.get("content-type") ?? "").startsWith("text/plain")) {
    throw new Error("Google Docs-nya nggak bisa dibaca. Bagikan dulu sebagai \"Siapa saja yang memiliki link\", lalu coba lagi. Kalau nggak mau dibuka ke publik, download jadi PDF dan upload filenya.");
  }
  const text = (await res.text()).replace(/^﻿/, "").trim();
  if (!text) throw new Error("Google Docs-nya kosong.");
  if (text.length > MAX_CV_CHARS) {
    throw new Error(
      `Dokumennya ${text.length.toLocaleString("id-ID")} karakter, kepanjangan buat satu CV. ` +
        "Kalau isinya banyak tab, buka tab CV lo, lalu salin alamatnya lagi (harus ada ?tab=…).",
    );
  }
  return text;
}

/** One file out of a zip archive, without a zip library: a .docx only needs `word/document.xml`. */
function unzipEntry(zip: Buffer, name: string): Buffer | null {
  // End-of-central-directory record: within the last 64 KB + 22 bytes.
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = zip.readUInt16LE(eocd + 10);
  let p = zip.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= zip.length; n++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) return null;
    const method = zip.readUInt16LE(p + 10);
    const size = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const extraLen = zip.readUInt16LE(p + 30);
    const commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    if (zip.toString("utf8", p + 46, p + 46 + nameLen) === name) {
      if (zip.readUInt32LE(local) !== 0x04034b50) return null;
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const data = zip.subarray(start, start + size);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return zlib.inflateRawSync(data, { maxOutputLength: 20_000_000 });
      return null;
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

/** The text of a Word .docx file: one line per paragraph, tabs between table cells. */
export function docxText(file: Buffer): string {
  let xml: Buffer | null = null;
  try {
    xml = unzipEntry(file, "word/document.xml");
  } catch {
    xml = null;
  }
  if (!xml) throw new Error("File Word-nya nggak kebaca. Simpan ulang sebagai .docx (bukan .doc), atau jadikan PDF.");
  return xml
    .toString("utf8")
    .replace(/<w:tab\b[^>]*\/>/g, "\t")
    .replace(/<w:(br|cr)\b[^>]*\/>/g, "\n")
    .replace(/<\/w:tc>/g, "\t")
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e])
    .replace(/&#(x?)([0-9a-f]+);/gi, (_, hex: string, code: string) => String.fromCodePoint(parseInt(code, hex ? 16 : 10)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Turn a link or a file path into what `importCv` takes. A PDF stays a path,
 * everything else becomes text.
 */
export async function readCvSource(input: string): Promise<{ rawText: string } | { pdfPath: string }> {
  const kind = cvSourceKind(input);
  if (kind === "gdoc") return { rawText: await fetchGoogleDocText(input) };
  if (!kind) {
    throw new Error(
      /^https?:\/\//i.test(input.trim())
        ? "Cuma link Google Docs yang bisa. Dari situs lain, download CV-nya jadi PDF dulu."
        : "File ini nggak bisa dipakai. Pakai PDF, Word .docx, .txt, atau link Google Docs.",
    );
  }
  if (!fs.existsSync(input)) throw new Error(`File CV nggak ketemu: ${input}`);
  if (kind === "pdf") return { pdfPath: input };
  const rawText = kind === "docx" ? docxText(fs.readFileSync(input)) : fs.readFileSync(input, "utf8").trim();
  if (!rawText) throw new Error("File CV-nya nggak ada teksnya. Kalau hasil scan, pakai versi yang teksnya bisa disalin.");
  return { rawText };
}
