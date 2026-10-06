import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { CV_DIR } from "../db";

let browser: Browser | null = null;

async function getBrowser() {
  if (!browser || !browser.isConnected()) browser = await chromium.launch({ headless: true });
  return browser;
}

export async function htmlToPdf(html: string, fileName: string): Promise<string> {
  fs.mkdirSync(CV_DIR, { recursive: true });
  const out = path.join(CV_DIR, fileName);
  const page = await (await getBrowser()).newPage();
  try {
    await page.setContent(html, { waitUntil: "load" });
    await page.pdf({ path: out, format: "A4", printBackground: true, preferCSSPageSize: true });
  } finally {
    await page.close();
  }
  return out;
}

export async function closePdfBrowser() {
  await browser?.close().catch(() => {});
  browser = null;
}

/** "Jane Doe" + "Acme Corp" → "Jane_Doe_CV_Acme_Corp_42.pdf" — recruiters see this filename. */
export function cvFileName(name: string, company: string, jobId: number, kind: "CV" | "Cover_Letter" = "CV") {
  const slug = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "").slice(0, 40);
  return `${slug(name) || "Candidate"}_${kind}_${slug(company) || "Company"}_${jobId}.pdf`;
}
