import { z } from "zod";
import { getConfig } from "../settings";
import { cvSchema, matchSchema, prepSchema, tailorSchema, type Cv, type JobRow, type Match } from "../types";
import { runClaude } from "./claude";

const MAX_JD_CHARS = 12_000;

function jobBlock(job: JobRow): string {
  const desc = (job.description_text ?? "").slice(0, MAX_JD_CHARS);
  return [
    `Title: ${job.title}`,
    `Company: ${job.company}`,
    job.location && `Location: ${job.location}`,
    job.seniority && `Seniority: ${job.seniority}`,
    job.employment_type && `Employment type: ${job.employment_type}`,
    job.industries && `Industry: ${job.industries}`,
    job.salary && `Salary: ${job.salary}`,
    "",
    "Description:",
    desc || "(no description captured)",
  ]
    .filter((l): l is string => typeof l === "string")
    .join("\n");
}

function extraInstructions(): string {
  const extra = getConfig("llm").extraInstructions.trim();
  return extra ? `\n\nThe candidate's standing instructions (follow them unless they conflict with the honesty rules):\n${extra}` : "";
}

function languageRule(match: Match | null): string {
  const pref = getConfig("llm").documentLanguage;
  const lang = pref === "auto" ? (match?.language ?? "en") : pref;
  return lang === "id"
    ? "Write all generated text in professional Bahasa Indonesia (keep established English tech terms as-is)."
    : "Write all generated text in professional English.";
}

// ---------------------------------------------------------------------------
// 1. Parse an uploaded / pasted CV into the structured master profile
// ---------------------------------------------------------------------------

export async function parseCv(rawText: string): Promise<Cv> {
  return runClaude({
    schema: cvSchema,
    system:
      "You convert résumé text into structured JSON. Copy facts verbatim; do not embellish, summarize away detail, or invent anything. " +
      "Keep every bullet point. Preserve dates as written. Use empty strings/arrays for missing fields.",
    prompt: `Convert this CV into the JSON schema.\n\n<cv>\n${rawText.slice(0, 40_000)}\n</cv>`,
    timeoutMs: 240_000,
  });
}

// ---------------------------------------------------------------------------
// 2. Score a job against the master CV
// ---------------------------------------------------------------------------

export function cvToText(cv: Cv): string {
  const lines: string[] = [`${cv.name} — ${cv.headline}`, cv.summary, ""];
  for (const e of cv.experience) {
    lines.push(`${e.title} @ ${e.company} (${e.start} – ${e.end})`);
    for (const b of e.bullets) lines.push(`  - ${b}`);
    if (e.tech.length) lines.push(`  tech: ${e.tech.join(", ")}`);
  }
  for (const p of cv.projects) {
    lines.push(`Project: ${p.name} — ${p.description}`);
    for (const b of p.bullets) lines.push(`  - ${b}`);
    if (p.tech.length) lines.push(`  tech: ${p.tech.join(", ")}`);
  }
  for (const ed of cv.education) lines.push(`Education: ${ed.degree} ${ed.field}, ${ed.school} (${ed.start} – ${ed.end})`);
  for (const s of cv.skills) lines.push(`Skills/${s.category}: ${s.items.join(", ")}`);
  if (cv.certifications.length) lines.push(`Certifications: ${cv.certifications.join("; ")}`);
  if (cv.languages.length) lines.push(`Languages: ${cv.languages.join(", ")}`);
  if (cv.achievements.length) lines.push(`Achievements: ${cv.achievements.join("; ")}`);
  return lines.join("\n");
}

export async function scoreJob(job: JobRow, cv: Cv): Promise<Match> {
  return runClaude({
    schema: matchSchema,
    model: getConfig("llm").scoringModel,
    system:
      "You are a pragmatic technical recruiter. Judge how well a candidate fits a job based ONLY on the evidence in their CV. " +
      "Scoring guide: 85-100 = meets nearly all must-haves, apply now; 70-84 = solid fit with minor gaps; 50-69 = stretch, some must-haves missing; " +
      "<50 = poor fit or wrong seniority/field. Penalise hard requirements that are clearly unmet (years of experience, mandatory tech, language, location/onsite). " +
      "matchedSkills/missingSkills: short canonical skill names (e.g. 'React', 'PostgreSQL', 'English fluency'). " +
      "redFlags: things the candidate should know before applying (unrealistic scope, onsite in another city, very low seniority mismatch, etc.). " +
      "language: the language the job posting is written in ('id' for Bahasa Indonesia, otherwise 'en').",
    prompt: `<job>\n${jobBlock(job)}\n</job>\n\n<candidate_cv>\n${cvToText(cv)}\n</candidate_cv>`,
    timeoutMs: 120_000,
  });
}

// ---------------------------------------------------------------------------
// 3. Tailor CV + cover letter for one job
// ---------------------------------------------------------------------------

export async function tailorForJob(job: JobRow, cv: Cv, match: Match | null) {
  const applicant = getConfig("applicant");
  return runClaude({
    schema: tailorSchema,
    system: `You are an expert CV writer who tailors a candidate's CV to a specific job WITHOUT ever misrepresenting them.

Honesty rules — these are absolute:
- Use ONLY facts present in the master CV. Never add employers, titles, dates, degrees, certifications, metrics, tools, or skills that aren't there.
- You MAY: rewrite the headline and summary for this role; reorder and rephrase bullets to foreground relevant work using the job's vocabulary where it truthfully applies; drop or shorten irrelevant bullets/projects; reorder and regroup skills so the relevant ones come first; choose which projects to include.
- If the job asks for something the candidate lacks, leave it out. Do not imply it.
- Keep dates, company names and job titles exactly as in the master CV.
- Keep it to what fits on 1–2 pages: at most ~5 bullets for recent roles, ~2 for older ones.

"changes": a short list (max 8) explaining what you changed and why, so the candidate can review quickly.

"coverLetter": 180–280 words, plain text with paragraph breaks, no placeholders like [Company]. Open with why this role/company specifically, connect 2–3 concrete achievements from the CV to the job's needs, close with a confident call to action. Sign with the candidate's name. No clichés like "I am writing to express my interest". Don't volunteer weaknesses or list skills the candidate lacks — simply focus on what they genuinely bring.

${languageRule(match)}${extraInstructions()}`,
    prompt: `<job>\n${jobBlock(job)}\n</job>\n\n${
      match
        ? `<fit_analysis>\nScore ${match.score}. Matched: ${match.matchedSkills.join(", ")}. Missing: ${match.missingSkills.join(", ")}.\n</fit_analysis>\n\n`
        : ""
    }<master_cv_json>\n${JSON.stringify(cv)}\n</master_cv_json>\n\n<candidate_contact>\n${JSON.stringify({
      name: applicant.fullName || cv.name,
      email: applicant.email || cv.contact.email,
      phone: applicant.phone || cv.contact.phone,
      location: applicant.city || cv.contact.location,
    })}\n</candidate_contact>`,
    timeoutMs: 360_000,
  });
}

// ---------------------------------------------------------------------------
// 4. Interview prep pack (with live web research)
// ---------------------------------------------------------------------------

export async function buildPrepPack(job: JobRow, cv: Cv, stage: string, match: Match | null) {
  return runClaude({
    schema: prepSchema,
    tools: ["WebSearch", "WebFetch"],
    system: `You are an interview coach preparing a candidate for the "${stage}" stage at a specific company.

First research the company on the web: what it does, products, business model, size/funding, culture/values, engineering blog or tech stack, and news from the last 12 months. Prefer the company's own site, its careers/LinkedIn page, reputable news, and Glassdoor-style interview reports. Put every URL you relied on in company.sources. If you can't verify something, say so instead of guessing.

Then prepare:
- role: what the team actually needs, the key requirements, the candidate's genuine strengths for it (from their CV), and honest gaps with a concrete way to address each in the interview.
- pitch: a 60-second "tell me about yourself" tailored to this role, first person, using only real CV facts.
- likelyQuestions: 10–14 questions realistic for this stage (HR stages: motivation, culture, salary, logistics; user/technical: role-specific and behavioral). suggestedAnswer uses STAR for behavioral questions and draws only on real CV experience.
- questionsToAsk: 6–8 sharp questions that show research.
- checklist: concrete prep to-dos for the day before and day of (docs, setup, things to review).
- salaryNotes: realistic range guidance for this role/location if you can find data, with the source; otherwise how to handle the question.

${languageRule(match)}${extraInstructions()}`,
    prompt: `<job>\n${jobBlock(job)}\n</job>\n\n<candidate_cv>\n${cvToText(cv)}\n</candidate_cv>${
      match ? `\n\n<fit_analysis>\n${JSON.stringify(match)}\n</fit_analysis>` : ""
    }`,
    timeoutMs: 900_000,
  });
}

// ---------------------------------------------------------------------------
// 5. Short messages (follow-up, thank-you, recruiter outreach, screening answer)
// ---------------------------------------------------------------------------

export const MESSAGE_KINDS = {
  follow_up: "a polite follow-up email asking about the status of the application",
  thank_you: "a thank-you note to send within 24h after the interview, referencing the role",
  outreach: "a short LinkedIn connection note (max 300 characters) to the recruiter or hiring manager for this role",
  negotiation: "a respectful salary negotiation reply that anchors on the candidate's value",
} as const;
export type MessageKind = keyof typeof MESSAGE_KINDS;

export async function writeMessage(job: JobRow, cv: Cv, kind: MessageKind, context: string, match: Match | null) {
  return runClaude({
    schema: z.object({ subject: z.string(), body: z.string() }),
    system: `Write ${MESSAGE_KINDS[kind]}. Be concise, warm, specific, and human — no clichés, no placeholders. Use only true facts from the candidate's CV. Subject may be empty for LinkedIn notes. ${languageRule(match)}${extraInstructions()}`,
    prompt: `<job>\n${jobBlock(job)}\n</job>\n\n<candidate>\n${cv.name} — ${cv.headline}\n${cv.summary}\n</candidate>\n\n<context_from_candidate>\n${context || "(none)"}\n</context_from_candidate>${
      job.contact_name ? `\n\nRecipient: ${job.contact_name}` : ""
    }`,
    timeoutMs: 180_000,
  });
}
