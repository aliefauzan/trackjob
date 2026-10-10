import fs from "node:fs";
import path from "node:path";
import { chromium, type BrowserContext, type Locator, type Page } from "playwright";
import { currentOwnerId } from "../auth";
import { BROWSER_PROFILE_DIR } from "../db";
import { getConfig } from "../settings";
import { listAnswers, upsertAnswer } from "../repo";
import type { ApplicantConfig } from "../config";
import type { AnswerRow, JobRow } from "../types";
import { sleep } from "../scraper/linkedin";

/**
 * Semi-automatic apply assistant.
 *
 * Opens a real, visible Chromium window using your own LinkedIn login (saved in
 * data/browser-profile), opens the job, starts Easy Apply, fills the fields it
 * knows (contact info, CV upload, answers from your Answer Bank) and steps
 * through the form — then STOPS at "Submit application". You review and click
 * Submit yourself. It never submits on its own.
 */

export interface ApplyOutcome {
  status: "submitted" | "handed_off" | "external_opened" | "login_required" | "closed";
  message: string;
  unknownQuestions: string[];
}

type Progress = (msg: string) => void;

const SUBMITTED_TEXT = /application (was )?sent|your application was submitted|lamaran (anda )?(telah )?terkirim/i;

export async function openProfileContext(ownerId?: string): Promise<BrowserContext> {
  const profileDir = path.join(BROWSER_PROFILE_DIR, ownerId ?? await currentOwnerId());
  fs.mkdirSync(profileDir, { recursive: true });
  return chromium.launchPersistentContext(profileDir, {
    headless: false,
    viewport: null,
    args: ["--start-maximized"],
  });
}

export async function isLoggedIn(page: Page): Promise<boolean> {
  const cookies = await page.context().cookies("https://www.linkedin.com");
  return cookies.some((c) => c.name === "li_at");
}

export async function waitForLogin(page: Page, progress: Progress, timeoutMs = 5 * 60_000) {
  if (await isLoggedIn(page)) return true;
  await page.goto("https://www.linkedin.com/login", { waitUntil: "domcontentloaded" });
  progress("Not logged in to LinkedIn — log in in the opened browser window (once; it's remembered).");
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (page.isClosed()) return false;
    if (await isLoggedIn(page)) return true;
    await sleep(2000);
  }
  return false;
}

export async function runApplyAssistant(
  job: JobRow,
  files: { cvPdf: string | null; coverLetterPdf: string | null },
  progress: Progress,
): Promise<ApplyOutcome> {
  const [applicant, answers] = await Promise.all([getConfig("applicant"), listAnswers()]);
  const ctx = await openProfileContext();
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  const unknownQuestions: string[] = [];
  try {
    if (job.source !== "linkedin") {
      progress(`Opening the ${job.source} posting. Apply there, then mark the job as Applied.`);
      await page.goto(job.url, { waitUntil: "domcontentloaded" });
      return await waitForUser(page, ctx, progress, "external_opened", unknownQuestions);
    }
    if (!(await waitForLogin(page, progress))) {
      return { status: "login_required", message: "LinkedIn login was not completed.", unknownQuestions };
    }

    progress("Opening job page…");
    await page.goto(job.url, { waitUntil: "domcontentloaded" });
    await sleep(2500);

    const applyBtn = page
      .locator("button.jobs-apply-button, button[aria-label*='Easy Apply'], button[aria-label*='Apply to']")
      .filter({ visible: true })
      .first();
    if (!(await applyBtn.count())) {
      progress("No apply button found (job may be closed or already applied). Browser left open for you.");
      return await waitForUser(page, ctx, progress, "handed_off", unknownQuestions);
    }

    const label = ((await applyBtn.getAttribute("aria-label")) ?? (await applyBtn.innerText())).toLowerCase();
    if (!label.includes("easy apply")) {
      await applyBtn.click();
      progress("External application — company site opened in the browser. Finish there, then mark the job as Applied.");
      return await waitForUser(page, ctx, progress, "external_opened", unknownQuestions);
    }

    await applyBtn.click();
    const dialog = page.locator("[role=dialog]").filter({ visible: true }).first();
    await dialog.waitFor({ timeout: 15_000 });

    for (let step = 1; step <= 15; step++) {
      await sleep(1200);
      progress(`Filling Easy Apply step ${step}…`);
      await fillStep(dialog, files, unknownQuestions, applicant, answers);

      const submit = dialog.getByRole("button", { name: /submit application|kirim lamaran/i });
      if (await submit.isVisible().catch(() => false)) {
        await submit.evaluate((el) => {
          (el as HTMLElement).style.outline = "4px solid #f59e0b";
          (el as HTMLElement).scrollIntoView({ block: "center" });
        });
        progress("Ready on the review screen. Check everything, then click “Submit application” yourself.");
        return await waitForUser(page, ctx, progress, "handed_off", unknownQuestions);
      }

      const next = dialog
        .getByRole("button", { name: /^(review|next|continue|tinjau|berikutnya|lanjut)/i })
        .filter({ visible: true })
        .first();
      if (!(await next.count())) break;
      await next.click();
      await sleep(1200);

      const errors = dialog.locator(".artdeco-inline-feedback--error").filter({ visible: true });
      if (await errors.count()) {
        progress("Some questions need your answer — fill them in the browser and continue. I'll watch for the submission.");
        return await waitForUser(page, ctx, progress, "handed_off", unknownQuestions);
      }
    }

    progress("Couldn't finish the form automatically — continue in the browser window.");
    return await waitForUser(page, ctx, progress, "handed_off", unknownQuestions);
  } finally {
    // Remember new screening questions so you can answer them once in the Answer Bank.
    const known = new Set(answers.map((answer) => norm(answer.question)));
    for (const question of new Set(unknownQuestions)) {
      if (!known.has(norm(question))) await upsertAnswer({ question, answer: "", tags: "linkedin,unanswered" });
    }
    await ctx.close().catch(() => {});
  }
}

/** Keep the browser open until the user submits (detected) or closes the window. */
async function waitForUser(
  page: Page,
  ctx: BrowserContext,
  progress: Progress,
  fallback: ApplyOutcome["status"],
  unknownQuestions: string[],
): Promise<ApplyOutcome> {
  const deadline = Date.now() + 30 * 60_000;
  while (Date.now() < deadline) {
    if (page.isClosed() || ctx.pages().length === 0) {
      return { status: fallback === "handed_off" ? "closed" : fallback, message: "Browser closed.", unknownQuestions };
    }
    const body = await page.locator("body").innerText().catch(() => "");
    if (SUBMITTED_TEXT.test(body)) {
      progress("Submission detected 🎉");
      await sleep(1500);
      return { status: "submitted", message: "LinkedIn confirmed the application was sent.", unknownQuestions };
    }
    await sleep(2000);
  }
  return { status: fallback, message: "Stopped watching after 30 minutes.", unknownQuestions };
}

// ---------------------------------------------------------------------------
// Field filling
// ---------------------------------------------------------------------------

function norm(s: string) {
  return s.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
}

function similarity(a: string, b: string) {
  const A = new Set(norm(a).split(" ").filter((w) => w.length > 2));
  const B = new Set(norm(b).split(" ").filter((w) => w.length > 2));
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const w of A) if (B.has(w)) hit++;
  return hit / Math.max(A.size, B.size);
}

function answerFor(question: string, a: ApplicantConfig, answers: AnswerRow[]): string | null {
  const q = norm(question);
  const builtin: [RegExp, string][] = [
    // Before the city rule: "willing to relocate to another location?" is a Yes/No question.
    [/(relocat|pindah domisili|bersedia ditempatkan|penempatan)/, a.willingToRelocate ? "Yes" : ""],
    [/(english|bahasa inggris)/, a.englishLevel],
    [/(when can you start|earliest start|available to start|start date|kapan bisa mulai)/, a.availableFrom || a.noticePeriod],
    [/(mobile|phone|telepon|nomor hp|whatsapp)/, a.phone],
    [/^(email|e mail)/, a.email],
    [/(city|kota|location|lokasi)/, a.city],
    [/linkedin/, a.linkedinUrl],
    [/github/, a.githubUrl],
    [/(portfolio|website|personal site)/, a.portfolioUrl],
    [/(salary|gaji|compensation|ctc)/, a.expectedSalary],
    [/(notice period|masa pemberitahuan|start date|available to start)/, a.noticePeriod],
    [/^(first name|nama depan)/, a.fullName.split(" ")[0] ?? ""],
    [/^(last name|nama belakang)/, a.fullName.split(" ").slice(1).join(" ")],
    [/^(full name|nama lengkap|name)$/, a.fullName],
  ];
  // First matching rule owns the question; an empty value falls through to the Answer Bank, not to a later rule.
  const rule = builtin.find(([re]) => re.test(q));
  if (rule?.[1]) return rule[1];

  let best: { score: number; answer: string } | null = null;
  for (const row of answers) {
    if (!row.answer.trim()) continue;
    const s = similarity(question, row.question);
    if (s >= 0.6 && (!best || s > best.score)) best = { score: s, answer: row.answer };
  }
  if (best) return best.answer;

  // "How many years of experience do you have with X?" with no specific answer → overall years.
  if (/years? of (work )?experience|berapa tahun/.test(q) && a.yearsOfExperience) return a.yearsOfExperience;
  return null;
}

async function labelFor(field: Locator): Promise<string> {
  return field.evaluate((el) => {
    const id = el.getAttribute("id");
    const byFor = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
    const text =
      byFor?.textContent ||
      el.getAttribute("aria-label") ||
      el.closest("fieldset")?.querySelector("legend")?.textContent ||
      el.closest("div")?.querySelector("label")?.textContent ||
      "";
    return text.replace(/\s+/g, " ").trim();
  });
}

async function fillStep(
  dialog: Locator,
  files: { cvPdf: string | null; coverLetterPdf: string | null },
  unknown: string[],
  applicant: ApplicantConfig,
  answers: AnswerRow[],
) {
  // File uploads: résumé and (if asked) cover letter.
  const fileInputs = dialog.locator("input[type=file]");
  for (let i = 0; i < (await fileInputs.count()); i++) {
    const input = fileInputs.nth(i);
    const label = (await labelFor(input)).toLowerCase();
    const isCover = /cover/.test(label) || /cover/.test((await input.getAttribute("id")) ?? "");
    const file = isCover ? files.coverLetterPdf : files.cvPdf;
    if (file && fs.existsSync(file)) await input.setInputFiles(file).catch(() => {});
  }

  // Text inputs and textareas.
  const texts = dialog.locator("input[type=text], input[type=tel], input[type=email], input[type=number], input:not([type]), textarea");
  for (let i = 0; i < (await texts.count()); i++) {
    const f = texts.nth(i);
    if (!(await f.isVisible().catch(() => false))) continue;
    if ((await f.inputValue().catch(() => "")).trim()) continue;
    const q = await labelFor(f);
    const ans = q ? answerFor(q, applicant, answers) : null;
    if (ans) {
      const numeric = (await f.getAttribute("type")) === "number" || /years|tahun|number|angka/i.test(q);
      await f.fill(numeric ? (ans.match(/\d+(\.\d+)?/)?.[0] ?? ans) : ans);
      // LinkedIn's location fields are typeaheads; pick the first suggestion.
      if (/city|location|kota/i.test(q)) {
        await sleep(800);
        await f.press("ArrowDown").catch(() => {});
        await f.press("Enter").catch(() => {});
      }
    } else if (q) unknown.push(q);
  }

  // Dropdowns.
  const selects = dialog.locator("select");
  for (let i = 0; i < (await selects.count()); i++) {
    const s = selects.nth(i);
    const current = await s.evaluate((el) => (el as HTMLSelectElement).selectedIndex);
    const firstIsPlaceholder = await s.evaluate((el) => /select|pilih/i.test((el as HTMLSelectElement).options[0]?.text ?? ""));
    if (current > 0 || (current === 0 && !firstIsPlaceholder)) continue;
    const q = await labelFor(s);
    const ans = q ? answerFor(q, applicant, answers) : null;
    if (!ans) {
      if (q) unknown.push(q);
      continue;
    }
    const options = await s.evaluate((el) => [...(el as HTMLSelectElement).options].map((o) => o.text.trim()));
    const pick = options.find((o) => norm(o) === norm(ans)) ?? options.find((o) => norm(o).startsWith(norm(ans)));
    if (pick) await s.selectOption({ label: pick });
    else unknown.push(q);
  }

  // Radio groups (Yes/No questions).
  const fieldsets = dialog.locator("fieldset");
  for (let i = 0; i < (await fieldsets.count()); i++) {
    const fs_ = fieldsets.nth(i);
    if (!(await fs_.locator("input[type=radio]").count())) continue;
    if (await fs_.locator("input[type=radio]:checked").count()) continue;
    const q = ((await fs_.locator("legend").first().innerText().catch(() => "")) || "").replace(/\s+/g, " ").trim();
    const ans = q ? answerFor(q, applicant, answers) : null;
    if (!ans) {
      if (q) unknown.push(q);
      continue;
    }
    const option = fs_.locator("label").filter({ hasText: new RegExp(`^\\s*${ans.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i") }).first();
    if (await option.count()) await option.click().catch(() => {});
    else unknown.push(q);
  }
}
