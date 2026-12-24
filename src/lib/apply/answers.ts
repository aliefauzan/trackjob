import { fullLink } from "../cv/safe-href";
import { listAnswers, upsertAnswer } from "../repo";
import { getConfig, getProfile, setConfig } from "../settings";
import type { ApplicantConfig } from "../config";
import type { AnswerRow, Cv } from "../types";

/**
 * Answer matching shared by every apply path: the LinkedIn Easy Apply assistant
 * and the browser extension (which fills forms on any ATS).
 *
 * Order: this exact question in the Answer Bank → Profile → Applicant details
 * (gaps filled from the master CV) → a similar question in the Answer Bank → facts read straight off the master CV (school, degree, current job,
 * skills…). Nothing is invented: every answer is something you wrote somewhere.
 */

export function norm(s: string) {
  return s.toLowerCase().replace(/['’`]/g, "").replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
}

/** Words nearly every question has. Counting them made "What is your English level?" match "What is your education level?". */
const FILLER = new Set("what which your the you are for and this that with have has does did was were will would can could please tell from into any apa apakah yang anda kamu untuk dan dengan dari ini itu".split(" "));

function similarity(a: string, b: string) {
  if (norm(a) === norm(b)) return 1;
  const words = (s: string) => new Set(norm(s).split(" ").filter((w) => w.length > 2 && !FILLER.has(w)));
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  let hit = 0;
  for (const w of A) if (B.has(w)) hit++;
  return hit / Math.max(A.size, B.size);
}

type TextField = {
  [K in keyof ApplicantConfig]: ApplicantConfig[K] extends string ? K : never;
}[keyof ApplicantConfig];

interface Rule {
  re: RegExp;
  value: (a: ApplicantConfig) => string;
  /** Applicant detail this question writes back to when you answer it yourself. */
  field?: TextField;
  /** The value is a Yes/No answer. Other details never answer "Are you …?" or "Do you …?". */
  yesNo?: boolean;
}

const YES_NO = /^(do|does|are|is|have|has|will|would|can|did|apakah|bersedia)\b/;
/** They name a detail, but ask for something else than yours. */
const NOT_MINE = /(hear|heard|find out|found out|learn) (about|of)|emergency|kontak darurat|country code|kode negara|password|kata sandi/;

const PAY = /(salary|gaji|compensation|ctc)/;
/** What you earn now. The salary you ask for must never answer that. */
const isPayNow = (q: string) => PAY.test(q) && !/(expect|desired|harap|ekspektasi)/.test(q) && /(current|present|previous|\blast\b|terakhir|saat ini|sekarang)/.test(q);
/** The currency a question or an amount names. */
const CURRENCY: [RegExp, string][] = [
  [/\busd\b|us\$|\bdollars?\b|\bdolar\b/i, "usd"], [/\bsgd\b|s\$/i, "sgd"], [/\beuros?\b|\beur\b|€/i, "eur"], [/\bgbp\b|£/i, "gbp"], [/\baud\b/i, "aud"], [/\bmyr\b/i, "myr"], [/\$/, "usd"], [/\bidr\b|\brupiah\b|\brp\b/i, "idr"],
];
const currencyOf = (s: string) => CURRENCY.find(([re]) => re.test(s))?.[1];
/** "12000000" is no answer to "expected salary in USD". An amount without a currency is rupiah. */
const sameCurrency = (question: string, amount: string) => {
  const asked = currencyOf(question);
  return !asked || asked === (currencyOf(amount) ?? "idr");
};

// First matching rule owns the question; an empty value falls through to the Answer Bank, not to a later rule.
const RULES: Rule[] = [
  // Before the city rule: "willing to relocate to another location?" is a Yes/No question.
  { re: /(relocat|pindah domisili|bersedia ditempatkan|penempatan)/, value: (a) => (a.willingToRelocate ? "Yes" : ""), yesNo: true },
  { re: /(english|bahasa inggris)/, value: (a) => a.englishLevel, field: "englishLevel" },
  {
    re: /(when can you start|earliest start|available to start|start date|kapan bisa mulai)/,
    value: (a) => a.availableFrom || a.noticePeriod,
    field: "availableFrom",
  },
  { re: /(mobile|phone|telepon|nomor hp|whatsapp)/, value: (a) => a.phone, field: "phone" },
  { re: /^(email|e mail)/, value: (a) => a.email, field: "email" },
  { re: /(city|kota|location|lokasi)/, value: (a) => a.city, field: "city" },
  { re: /linkedin/, value: (a) => a.linkedinUrl, field: "linkedinUrl" },
  { re: /github/, value: (a) => a.githubUrl, field: "githubUrl" },
  { re: /(portfolio|website|personal site)/, value: (a) => a.portfolioUrl, field: "portfolioUrl" },
  { re: PAY, value: (a) => a.expectedSalary, field: "expectedSalary" },
  { re: /(notice period|masa pemberitahuan)/, value: (a) => a.noticePeriod, field: "noticePeriod" },
  { re: /^(first name|given name|nama depan)/, value: (a) => a.fullName.split(" ")[0] ?? "" },
  { re: /^(last name|family name|surname|nama belakang)/, value: (a) => a.fullName.split(" ").slice(1).join(" ") },
  { re: /^(full name|nama lengkap|name|your name|legal name)$/, value: (a) => a.fullName, field: "fullName" },
  { re: /^(how many )?years? of (work |professional )?experience$|^(total )?(work )?experience years$/, value: (a) => a.yearsOfExperience, field: "yearsOfExperience" },
];

const ruleFor = (question: string) => {
  const q = norm(question);
  if (NOT_MINE.test(q) || isPayNow(q)) return undefined;
  const rule = RULES.find((r) => r.re.test(q));
  return rule && (rule.yesNo || !YES_NO.test(q)) ? rule : undefined;
};

// ---------------------------------------------------------------------------
// Master CV
// ---------------------------------------------------------------------------

const PRESENT = /^(present|now|current|sekarang|saat ini)$/i;
const yearOf = (s: string) => Number(s.match(/(19|20)\d{2}/)?.[0] ?? 0);

function linkFor(cv: Cv, test: RegExp) {
  return fullLink(cv.contact.links.find((link) => test.test(link.label) || test.test(link.url))?.url ?? "");
}

/** Applicant details with empty fields taken from the master CV. What you typed in Profile always wins. */
export function withCvFallback(a: ApplicantConfig, cv: Cv | null): ApplicantConfig {
  if (!cv) return a;
  const portfolio = fullLink(cv.contact.links.find((link) => !/linkedin|github/i.test(`${link.label} ${link.url}`))?.url ?? "");
  return {
    ...a,
    fullName: a.fullName || cv.name,
    email: a.email || cv.contact.email,
    phone: a.phone || cv.contact.phone,
    city: a.city || cv.contact.location.split(",")[0]?.trim() || "",
    linkedinUrl: a.linkedinUrl || linkFor(cv, /linkedin/i),
    githubUrl: a.githubUrl || linkFor(cv, /github/i),
    portfolioUrl: a.portfolioUrl || portfolio,
  };
}

const COUNTRY = /\b(indonesia|singapore|singapura|malaysia|australia|new zealand|japan|jepang|india|philippines|filipina|vietnam|thailand|china|hong kong|taiwan|korea|united states|usa|u s|the us|canada|united kingdom|uk|ireland|germany|jerman|netherlands|belanda|france|spain|portugal|poland|switzerland|sweden|european union|eu|uae|united arab emirates|dubai|saudi arabia|qatar)\b/;

/** Questions about being allowed to work somewhere. The answer depends on the country, so a similar question is not enough. */
function permitKind(q: string): "sponsor" | "allowed" | null {
  if (/sponsor/.test(q)) return "sponsor";
  return /(authori[sz]ed|eligible|right|permitted|allowed|izin) (to )?(work|kerja|bekerja)|izin kerja|work (authori[sz]ation|permit)/.test(q) ? "allowed" : null;
}

/** The saved answer for the same country. Without a country only when every saved answer is the same; else you decide. */
function permitAnswer(q: string, kind: "sponsor" | "allowed", answers: AnswerRow[]): string | null {
  const rows = answers.map((r) => ({ q: norm(r.question), answer: r.answer.trim() })).filter((r) => r.answer && permitKind(r.q) === kind);
  const country = COUNTRY.exec(q)?.[1];
  const outside = /\b(outside|luar)\b/;
  const fit = country ? rows.filter((r) => COUNTRY.exec(r.q)?.[1] === country && outside.test(r.q) === outside.test(q)) : rows;
  const said = new Set(fit.map((r) => r.answer.toLowerCase()));
  return said.size === 1 ? fit[0].answer : null;
}

/** Facts read straight off the CV for the education / current-job / skills questions most ATS forms ask. */
export function cvAnswer(question: string, cv: Cv | null): string | null {
  if (!cv) return null;
  const q = norm(question);
  // Yes/No questions ("Do you have a bachelor's degree?") need a Yes/No from the Answer Bank, not a CV line.
  if (YES_NO.test(q)) return null;
  const education = [...cv.education].sort((x, y) => (PRESENT.test(y.end) ? 9999 : yearOf(y.end)) - (PRESENT.test(x.end) ? 9999 : yearOf(x.end)))[0];
  const job = cv.experience.find((e) => PRESENT.test(e.end.trim())) ?? cv.experience[0];
  const skills = [...new Set(cv.skills.flatMap((group) => group.items))];

  const facts: [RegExp, string | undefined][] = [
    [/(gpa|ipk|grade point)/, education?.details.join(" ").match(/(?:gpa|ipk)[^\d]{0,10}(\d(?:[.,]\d{1,2})?)/i)?.[1]],
    [/(graduat|tahun lulus|completion (year|date))/, education ? String(yearOf(education.end) || education.end || "") : undefined],
    [/(field of study|major|jurusan|program studi|discipline|area of study)/, education?.field],
    [/(school|university|universitas|college|institution|kampus|perguruan tinggi)/, education?.school],
    [/(highest (level of )?(education|degree|qualification)|degree|gelar|jenjang|pendidikan terakhir)/, education?.degree],
    [/((current|most recent|latest|present) (company|employer)|perusahaan (saat ini|terakhir)|^employer$)/, job?.company],
    [/((current|most recent|latest|present) (job )?(title|position|role)|jabatan (saat ini|terakhir))/, job?.title],
    [/(professional )?headline/, cv.headline],
    [/(summary|about (yourself|you)|tell us about yourself|describe yourself|ringkasan|tentang (diri|anda))/, cv.summary],
    [/(certification|certificate|sertifikasi|sertifikat)/, cv.certifications.join(", ")],
    [/(languages? (you )?speak|spoken languages|^languages$|bahasa yang dikuasai)/, cv.languages.join(", ")],
    [/^((key |technical |main )?skills|keahlian|tech stack)$/, skills.join(", ")],
  ];
  return facts.find(([re]) => re.test(q))?.[1]?.trim() || null;
}

// ---------------------------------------------------------------------------
// Answering
// ---------------------------------------------------------------------------

export function answerFor(question: string, a: ApplicantConfig, answers: AnswerRow[], cv: Cv | null = null): string | null {
  const q = norm(question);
  // You answered exactly this question: "phone number (digits only)" is not the number from Data diri.
  const own = answers.find((row) => row.answer.trim() && norm(row.question) === q);
  if (own) return own.answer;

  const rule = ruleFor(question);
  const applicant = withCvFallback(a, cv);
  const pay = rule?.field === "expectedSalary";
  const fromRule = rule?.value(applicant);
  if (fromRule && !(pay && !sameCurrency(question, fromRule))) return fromRule;

  const permit = permitKind(q);
  if (permit) return permitAnswer(q, permit, answers);

  let best: { score: number; answer: string } | null = null;
  for (const row of answers) {
    if (!row.answer.trim() || isPayNow(q) !== isPayNow(norm(row.question))) continue;
    if (pay && !sameCurrency(question, `${row.question} ${row.answer}`)) continue;
    const s = similarity(question, row.question);
    if (s >= 0.6 && (!best || s > best.score)) best = { score: s, answer: row.answer };
  }
  if (best) return best.answer;

  const fromCv = rule ? null : cvAnswer(question, cv);
  if (fromCv) return fromCv;

  // "How many years of experience do you have with X?" with no specific answer → overall years.
  if (/years? of (work )?experience|berapa tahun/.test(q) && a.yearsOfExperience) return a.yearsOfExperience;
  return null;
}

/** Applicant details + Answer Bank + master CV, loaded together for a batch of questions. */
export async function loadAnswerSources() {
  const [applicant, bank, profile] = await Promise.all([getConfig("applicant"), listAnswers(), getProfile()]);
  return { applicant, bank, cv: profile.cv };
}

/** Add questions we couldn't answer to the Answer Bank (empty answer) so you answer each one once. */
export async function rememberUnanswered(questions: Iterable<string>, tags: string, existing?: AnswerRow[]) {
  const rows = existing ?? (await listAnswers());
  const known = new Set(rows.map((answer) => norm(answer.question)));
  let added = 0;
  for (const question of new Set(questions)) {
    const key = norm(question);
    if (!key || known.has(key)) continue;
    known.add(key);
    await upsertAnswer({ question: question.trim(), answer: "", tags });
    added++;
  }
  return added;
}

// ---------------------------------------------------------------------------
// Learning from what you typed
// ---------------------------------------------------------------------------

const GENERIC_COMPANY_WORDS = /\b(pt|tbk|cv|inc|ltd|llc|corp|corporation|co|company|group|indonesia|technologies|technology|tech|digital|solutions|international|global|labs)\b/g;

/** "PT Gojek Indonesia" → ["gojek"]; "Bank Central Asia" → ["bank central asia", "bank"]. */
export function companyNames(company: string): string[] {
  const core = norm(company).replace(GENERIC_COMPANY_WORDS, " ").replace(/\s+/g, " ").trim();
  if (core.length < 3) return [];
  const first = core.split(" ")[0];
  return [...new Set([core, ...(first.length >= 4 ? [first] : [])])];
}

export interface LearnedAnswer {
  question: string;
  answer: string;
  /** What this page sent last time for the same field, so a correction replaces it instead of being ignored. */
  previous?: string;
}

export interface LearnResult {
  profile: string[];
  bank: string[];
  skipped: string[];
}

/**
 * Save answers you typed into fields TrackJob couldn't fill. Standard fields
 * (phone, city, salary, …) go to Profile → Applicant details; everything else
 * to the Answer Bank. Never overwrites an answer you already had, unless it is
 * the one this same page saved a moment ago (you corrected yourself). Answers
 * that name the company are skipped: they'd be wrong for the next employer.
 */
export async function learnAnswers(items: LearnedAnswer[], company = ""): Promise<LearnResult> {
  const [applicant, bank] = await Promise.all([getConfig("applicant"), listAnswers()]);
  const result: LearnResult = { profile: [], bank: [], skipped: [] };
  const patch: Partial<ApplicantConfig> = {};
  const companyTerms = companyNames(company);
  // Word-prefix match, so "Gojek's" and "Gojek" both count.
  const mentionsCompany = (text: string) => companyTerms.some((term) => ` ${norm(text)}`.includes(` ${term}`));
  const writable = (current: string, previous?: string) => !current.trim() || (previous !== undefined && current.trim() === previous.trim());

  for (const { question, answer, previous } of items) {
    const value = answer.trim();
    if (!value || !norm(question)) continue;
    if (mentionsCompany(question) || mentionsCompany(value)) {
      result.skipped.push(question);
      continue;
    }

    const field = ruleFor(question)?.field;
    if (field) {
      if (writable(applicant[field], previous)) {
        patch[field] = value;
        result.profile.push(question);
      } else result.skipped.push(question);
      continue;
    }

    const row = bank.find((r) => norm(r.question) === norm(question));
    if (row && !writable(row.answer, previous)) {
      result.skipped.push(question);
      continue;
    }
    const tags = (row?.tags ?? "extension").split(",").filter((t) => t && t !== "unanswered");
    if (!tags.includes("learned")) tags.push("learned");
    await upsertAnswer({ id: row?.id, question: row?.question ?? question.trim(), answer: value, tags: tags.join(",") });
    result.bank.push(question);
  }

  if (Object.keys(patch).length) await setConfig("applicant", { ...applicant, ...patch });
  return result;
}
