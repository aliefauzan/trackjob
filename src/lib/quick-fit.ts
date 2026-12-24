import { openToJuniors, plainTitle, requiredYears } from "./filters";
import { isListPage } from "./scraper/web-job";
import type { JobRow } from "./types";

/**
 * Free, instant fit estimate (no LLM): role words in the title, CV skills in the posting,
 * seniority, location and freshness. It ranks the hundreds of unrated jobs so Best matches
 * is useful before (or without) AI rating. An AI score, when present, always wins.
 */
export type QuickFit = { score: number; matched: string[]; gaps: string[] };

/** For a job that has an AI rating: its estimate is never shown. */
export const NO_FIT: QuickFit = { score: 0, matched: [], gaps: [] };

export type QuickFitContext = {
  /** Role phrases the user searches for ("Backend Engineer", "DevOps"). */
  roles: string[];
  /** Skills from the master CV ("Go", "Docker", "Google Cloud"). */
  skills: string[];
  /** Years of experience above which a posting counts as too senior. */
  maxYears: number;
  /** Lower-case place words for the home country and its cities (small bonus). */
  home: string[];
  /** Other places the user searches on purpose (no penalty, no bonus). */
  targets?: string[];
  now?: number;
};

const GENERIC_ROLE = /\b(engineer|developer|programmer|software|swe|devops|sre|backend|back-end|full[ -]?stack|cloud|platform)\b/i;
/** Titles that are not engineering work even when they mention a role word ("Presales AI Engineer"). */
const NON_TECH =
  /\b(sales|presales|pre-sales|account (officer|executive|manager)|marketing|teknisi|technician|solar|civil|sipil|mechanical|mekanik|electrical|listrik|elektronik|site engineer(ing)?|engineer on site|on[- ]?site engineer|field service|accountant|akuntan|finance|admin(istrasi)?|guru|teacher|tutor|driver|kurir|cashier|kasir|recruiter|customer service|support|helpdesk|help desk|sap|abap|ifrs)\b/i;
/** Weaker hints of a non-engineering role; only count when no searched role is in the title. */
const NON_TECH_SOFT = /\b(hr|designer|content|copywriter|analyst|data center|consultant|konsultan|bisnis|business|officer|erp|innovator)\b/i;
const SENIOR = /\b(senior|sr\.?|lead|principal|staff|manager|head|director|vp|architect|chief|expert|specialist iii|level iii)\b/i;
const JUNIOR = /\b(junior|jr\.?|intern(ship)?|magang|graduate|entry[- ]level|fresh ?grad(uate)?|associate|trainee|i\b|level 1)\b/i;
const REMOTE = /\b(remote|wfh|work from home|anywhere|worldwide)\b/i;
/** Social posts, search-result pages and listicles that are not one job. */
const NOT_A_JOB =
  /^(send me a dm|loker )|\bdm\b.*\bpost\b|^\d[\d,.]*\+?\s.*\bjobs?\b.*\b(in|di)\b|\blowongan\b.*\bterbaru\b|\bjobs? (in|di) [a-z]+\s*(\(|$|-|–|\|)|\bcertification\b|^how to\b|\broadmap\b|\bcareer guide\b/i;

/** Factory automation ("Automation Engineer" who programs a PLC) is electrical work, not software. Two such words, so one PLC mention in a backend job is fine. */
const FACTORY = /\b(plc|mechatronics?|mekatronika|pneumati[ck]s?|scada|hmi|instrumentation|instrumentasi|omron|siemens|mitsubishi|keyence)\b/gi;
/** The level that some employers print above the ad on JobStreet: "Permanent - Full time, Mid-senior". */
const LEVEL_LINE = /\b(?:full|part) time,\s+(?:mid-senior|senior|lead|director|executive)\b/i;

/** Words that only an ad in another language is full of, against the same kind of words in English and Indonesian. */
const OTHER_WORDS = /\b(und|der|die|das|mit|für|wir|nous|vous|les|des|une|pour|avec|dans|el|los|las|una|para|con|você|uma|com|em|della|che|sono|nel|het|een|och|att)\b/gi;
const OUR_WORDS = /\b(the|and|to|of|with|for|you|dan|yang|untuk|dengan|di|dari|atau)\b/gi;
const OTHER_SCRIPT = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f\u0400-\u04ff]/g;
function otherLanguage(text: string): boolean {
  const n = (re: RegExp) => text.match(re)?.length ?? 0;
  return n(OTHER_SCRIPT) > text.length * 0.2 || n(OTHER_WORDS) > 10 + n(OUR_WORDS);
}

/** Job boards and aggregators that show up as the "company": a re-listing, not the employer. */
export const JOB_BOARD = /learn4good|karirhub|dapatkan pekerjaan|jobleads|loker\.id|kazokku|foundit|jooble|careerjet|glassdoor|indeed|talent\.com|jobstreet|lokerpintar|career center/i;

/** Skill spellings that mean the same thing; counted once under the first name. */
const SKILL_ALIASES: string[][] = [["Go", "Golang"], ["Google Cloud", "GCP"], ["Kubernetes", "K8s"], ["PostgreSQL", "Postgres"]];
function canonicalSkill(skill: string) {
  const group = SKILL_ALIASES.find((g) => g.some((a) => a.toLowerCase() === skill.toLowerCase()));
  return group ? group[0] : skill;
}

function words(s: string) {
  return s.toLowerCase();
}

/** One spelling for role words: "Full-Stack"/"Fullstack" -> "full stack", "Back-end" -> "backend". */
function normalizeRole(s: string) {
  return s
    .replace(/full[- ]?stack/gi, "full stack")
    .replace(/back[- ]?end/gi, "backend")
    .replace(/front[- ]?end/gi, "frontend")
    .replace(/\bsite reliability\b/gi, "sre")
    .replace(/\bdev ?ops\b/gi, "devops");
}

function wordRe(needle: string) {
  const esc = needle.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}+#])${esc}($|[^\\p{L}\\p{N}+#])`, "iu");
}

/** Regexes built once per context: scoring thousands of jobs must not recompile them per job. */
type Pattern = [name: string, lower: string, re: RegExp];
const compiled = new WeakMap<QuickFitContext, { roles: Pattern[]; skills: Pattern[] }>();
/** Cheap substring check first; the Unicode word-boundary regex only runs on a hit. */
const hit = (lowerText: string, text: string) => ([, lower, re]: Pattern) => lowerText.includes(lower) && re.test(text);
function patterns(ctx: QuickFitContext) {
  let p = compiled.get(ctx);
  if (!p) {
    p = {
      roles: roleCores(ctx.roles).map((r): Pattern => [r, r.trim().toLowerCase(), wordRe(r)]),
      skills: ctx.skills.filter((s) => s.trim()).map((s): Pattern => [s, s.trim().toLowerCase(), wordRe(s)]),
    };
    compiled.set(ctx, p);
  }
  return p;
}

/** "Backend Engineer" -> core role word(s) worth matching alone: "backend". */
function roleCores(roles: string[]): string[] {
  const filler = /\b(engineer|developer|programmer|dev|specialist|staff|officer)\b/gi;
  const out = new Set<string>();
  for (const r of roles) {
    const full = normalizeRole(r.trim().toLowerCase());
    if (!full) continue;
    out.add(full);
    const core = full.replace(filler, " ").replace(/\s+/g, " ").trim();
    // Two-letter cores ("ai") match too much ("AI Training Officer"); keep only the full phrase then.
    if (core.length >= 3 && core !== "software") out.add(core);
  }
  return [...out];
}

/** "Google Cloud (Cloud Run, Pub/Sub)" -> ["Google Cloud", "Cloud Run", "Pub/Sub"]; "TypeScript/JavaScript (Node.js)" -> [...]. */
export function skillTokens(items: string[]): string[] {
  const out = new Set<string>();
  for (const item of items) {
    for (const part of item.split(/[(),]/)) {
      // "TypeScript/JavaScript" is two skills; "Pub/Sub" or "CI/CD" is one.
      const pieces = part.split("/").map((p) => p.trim());
      const split = pieces.length > 1 && pieces.every((p) => p.length >= 4);
      for (const piece of split ? pieces : [part.trim()]) {
        if (piece.length >= 2 && piece.length <= 30) out.add(piece);
      }
    }
  }
  // Common aliases so "Go" also matches "Golang" and "Google Cloud" matches "GCP".
  if ([...out].some((s) => s.toLowerCase() === "go")) out.add("Golang");
  if ([...out].some((s) => /google cloud/i.test(s))) out.add("GCP");
  if ([...out].some((s) => /kubernetes/i.test(s))) out.add("K8s");
  if ([...out].some((s) => /postgres/i.test(s))) out.add("Postgres");
  return [...out];
}

export function quickFit(
  job: Pick<JobRow, "title" | "company" | "location" | "description_text" | "posted_at" | "seniority">,
  ctx: QuickFitContext,
): QuickFit {
  const title = normalizeRole(job.title ?? "");
  const desc = job.description_text ?? "";
  const where = words(job.location ?? "");
  const text = `${title}\n${desc}`;
  const matched: string[] = [];
  const gaps: string[] = [];
  let score = 20;

  if (NOT_A_JOB.test(title.trim()) || isListPage(title.trim())) return { score: 5, matched, gaps: ["not a single job posting"] };

  // Role fit from the title.
  const pats = patterns(ctx);
  const roleHit = pats.roles.find(hit(title.toLowerCase(), title))?.[0];
  if (roleHit) {
    score += 35;
    matched.push(`role: ${roleHit}`);
  } else if (GENERIC_ROLE.test(title)) {
    score += 15;
  } else {
    gaps.push("role not in your searches");
  }
  const factory = (!roleHit || roleHit.startsWith("automation")) && (text.match(FACTORY)?.length ?? 0) >= 2;
  const nonTech = NON_TECH.test(title) || (NON_TECH_SOFT.test(title) && !roleHit) || factory;
  if (nonTech) gaps.push("non-engineering title");

  // Seniority: the title, the board's level, and any "N years" ask in the text.
  const titleYears = /\b(\d{1,2})\s*(?:-|–|to)?\s*\d{0,2}\+?\s*(?:years?|yrs?|tahun)\b/i.exec(title);
  const years = requiredYears(desc) ?? (titleYears ? { years: Number(titleYears[1]), snippet: title } : null);
  const asksYears = years && years.years >= 2;
  const level = plainTitle(title, job.company);
  const senior = (/senior|lead|manager|director/i.test(job.seniority ?? "") && !openToJuniors(job)) || LEVEL_LINE.test(desc);
  if (SENIOR.test(level) || /\b(ii|iii|2|3)\s*$/i.test(title.replace(/[,(].*$/, "").trim()) || senior) {
    score -= 30;
    gaps.push("senior role");
  } else if (!asksYears && (JUNIOR.test(title) || /entry|intern|associate/i.test(job.seniority ?? ""))) {
    score += 10;
    matched.push("junior-friendly");
  }
  if (years && years.years > ctx.maxYears) {
    score -= years.years >= ctx.maxYears + 2 ? 30 : 20;
    gaps.push(`asks ${years.years}+ yrs`);
  } else if (asksYears) {
    score -= 12;
    gaps.push(`asks ${years.years}+ yrs`);
  }

  // CV skills named in the posting.
  const skillHits = pats.skills.filter(hit(text.toLowerCase(), text)).map(([s]) => canonicalSkill(s));
  const uniqueHits = [...new Map(skillHits.map((s) => [s.toLowerCase(), s])).values()];
  score += Math.min(uniqueHits.length * 5, 30);
  matched.push(...uniqueHits.slice(0, 6));
  // A one-line posting can't name skills; don't rank it below noisier long ones for that.
  if (desc.trim().length < 300 && roleHit && uniqueHits.length === 0) {
    score += 5;
    gaps.push("short description");
  }
  if (JOB_BOARD.test(job.company ?? "")) {
    score -= 15;
    gaps.push("job-board re-listing");
  }

  // Location.
  // "Remote - Latin America" / "US only" is remote for someone else.
  const otherRegion = /\b(latin america|latam|americas|us only|usa only|united states|canada|emea|europe only|eu only|uk only|brazil|mexico)\b/i.test(`${where} ${title}`);
  const remoteWord = REMOTE.test(where) || REMOTE.test(title);
  const remote = remoteWord && !otherRegion;
  const local = ctx.home.some((h) => where.includes(h));
  const target = (ctx.targets ?? []).some((t) => where.includes(t));
  // Before the searches, the CV and the city are filled in, nobody knows what is abroad.
  const unknownPlace = !where || /see post/.test(where) || !ctx.home.length;
  if (remote) {
    score += 10;
    matched.push("remote");
  } else if (local) {
    score += 5;
  } else if (remoteWord && otherRegion && !local) {
    score -= 25;
    gaps.push("other region only");
  } else if (target) {
    score -= 10;
    gaps.push("onsite abroad (searched)");
  } else if (!unknownPlace) {
    score -= 25;
    gaps.push("onsite abroad");
  }

  // Freshness.
  const now = ctx.now ?? Date.now();
  if (job.posted_at) {
    const days = (now - new Date(job.posted_at).getTime()) / 86_400_000;
    if (days > 30) {
      score -= 20;
      gaps.push("over a month old");
    } else if (days > 14) score -= 8;
    else if (days <= 3) {
      score += 5;
      matched.push("new this week");
    }
  } else {
    score -= 12;
    gaps.push("post date unknown");
  }

  if (nonTech) score = Math.min(score, 15);
  // Many skill words in the ad must not lift a job that you cannot take above the ones that you can.
  if (gaps.includes("onsite abroad") || gaps.includes("other region only")) score = Math.min(score, 40);
  if (otherLanguage(text)) {
    score = Math.min(score, 30);
    gaps.push("another language");
  }
  return { score: Math.max(0, Math.min(100, Math.round(score))), matched, gaps };
}
