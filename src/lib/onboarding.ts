import { z } from "zod";
import { REMOTE_BOARDS, type ExtraSourcesConfig, type SearchConfig } from "./config";
import { lastAssistantStatus } from "./llm/assistants";
import { runLightweight } from "./llm/lightweight";
import { cvToText } from "./llm/prompts";
import * as repo from "./repo";
import { readSessionStatus } from "./session-status";
import { getConfig, getProfile, hasLlmApiKey, setConfig } from "./settings";
import type { Cv, Stage } from "./types";

/**
 * First-run helpers shared by the setup script, the `tj` CLI and the app:
 * a one-click source preset, starter Answer Bank questions, search keywords
 * suggested from the CV, and the setup checklist.
 */

// --- Source preset -------------------------------------------------------------

type AtsCompany = ExtraSourcesConfig["ats"]["companies"][number];

/** Boards checked on 17 Dec 2026: each answered its public API and listed APAC or remote engineering jobs. */
export const PRESET_ATS: AtsCompany[] = [
  { ats: "greenhouse", slug: "canonical", name: "Canonical" },
  { ats: "greenhouse", slug: "grafanalabs", name: "Grafana Labs" },
  { ats: "greenhouse", slug: "okx", name: "OKX" },
  { ats: "greenhouse", slug: "coinbase", name: "Coinbase" },
  { ats: "greenhouse", slug: "datadog", name: "Datadog" },
  { ats: "greenhouse", slug: "databricks", name: "Databricks" },
  { ats: "greenhouse", slug: "twilio", name: "Twilio" },
  { ats: "greenhouse", slug: "airbnb", name: "Airbnb" },
  { ats: "greenhouse", slug: "agoda", name: "Agoda" },
  { ats: "greenhouse", slug: "xendit", name: "Xendit" },
  { ats: "greenhouse", slug: "stripe", name: "Stripe" },
  { ats: "greenhouse", slug: "vercel", name: "Vercel" },
  { ats: "greenhouse", slug: "scaleai", name: "Scale AI" },
  { ats: "lever", slug: "ninjavan", name: "Ninja Van" },
  { ats: "lever", slug: "palantir", name: "Palantir" },
  { ats: "ashby", slug: "airwallex", name: "Airwallex" },
  { ats: "ashby", slug: "openai", name: "OpenAI" },
  { ats: "ashby", slug: "ramp", name: "Ramp" },
  { ats: "ashby", slug: "elevenlabs", name: "ElevenLabs" },
  { ats: "ashby", slug: "replit", name: "Replit" },
  { ats: "ashby", slug: "sanity", name: "Sanity" },
  { ats: "ashby", slug: "n8n", name: "n8n" },
  { ats: "ashby", slug: "linear", name: "Linear" },
  { ats: "ashby", slug: "posthog", name: "PostHog" },
];

/**
 * Switch on the free job sites (no credits, no login) and add the starter list of
 * company career boards. Not MyCareersFuture (onsite in Singapore) and not the posts from
 * people who look for a developer: those only fit some people. Never switches anything off, and never touches Firecrawl.
 */
export async function applySourcePreset(): Promise<{ sources: string[]; companiesAdded: number }> {
  const cfg = await getConfig("search");
  const xs = cfg.extraSources;
  const on: string[] = [];
  const turn = (label: string, was: boolean) => {
    if (!was) on.push(label);
  };
  turn("Kalibrr", xs.kalibrr);
  turn("JobStreet", xs.jobstreet);
  turn("Glints", xs.glintsBrowser);
  turn("Remote boards", cfg.remoteBoards.enabled && cfg.remoteBoards.sources.length === REMOTE_BOARDS.length);
  turn("Web search", xs.agentReach.enabled && xs.agentReach.web);
  turn("Threads", xs.agentReach.enabled && xs.agentReach.threads);
  turn("Dealls", xs.boards.dealls);
  turn("Tech in Asia", xs.boards.techinasia);
  turn("Karirhub", xs.boards.karirhub);
  turn("Company career boards", xs.ats.enabled);
  const have = new Set(xs.ats.companies.map((c) => `${c.ats}:${c.slug}`));
  const add = PRESET_ATS.filter((c) => !have.has(`${c.ats}:${c.slug}`));
  await setConfig("search", {
    ...cfg,
    remoteBoards: { ...cfg.remoteBoards, enabled: true, sources: [...REMOTE_BOARDS] },
    extraSources: {
      ...xs,
      kalibrr: true,
      jobstreet: true,
      glintsBrowser: true,
      agentReach: { ...xs.agentReach, enabled: true, web: true, threads: true },
      boards: { ...xs.boards, dealls: true, techinasia: true, karirhub: true },
      ats: { ...xs.ats, enabled: true, companies: [...xs.ats.companies, ...add] },
    },
  });
  return { sources: on, companiesAdded: add.length };
}

// --- Starter Answer Bank -------------------------------------------------------

/** Questions application forms ask again and again. The Answers page offers the ones you have not answered yet. */
export const STARTER_QUESTIONS: { question: string; tags: string }[] = [
  { question: "Are you legally authorized to work in the country of this job?", tags: "work-auth" },
  { question: "Will you now or in the future require visa sponsorship?", tags: "work-auth" },
  { question: "What is your nationality / citizenship?", tags: "personal" },
  { question: "Are you willing to relocate?", tags: "location" },
  { question: "Where are you currently based?", tags: "location" },
  { question: "What is your full address?", tags: "location" },
  { question: "What is your postal code / ZIP code?", tags: "location" },
  { question: "What is your expected monthly salary?", tags: "salary" },
  { question: "What is your current or last monthly salary?", tags: "salary" },
  { question: "What is your notice period?", tags: "availability" },
  { question: "When can you start?", tags: "availability" },
  { question: "How many years of professional work experience do you have?", tags: "experience" },
  { question: "Do you have experience working with Scrum / Agile?", tags: "experience" },
  { question: "Which programming languages do you know?", tags: "skills" },
  { question: "What is your highest level of education?", tags: "education" },
  { question: "Which university did you attend?", tags: "education" },
  { question: "What was your major / field of study?", tags: "education" },
  { question: "What is your GPA?", tags: "education" },
  { question: "When did you graduate?", tags: "education" },
  { question: "What is your English proficiency level?", tags: "language" },
  { question: "What is your phone number (digits only)?", tags: "contact" },
  { question: "How did you hear about this job?", tags: "other" },
  { question: "Why do you want to work here?", tags: "other" },
  { question: "What is your gender? (optional)", tags: "personal,eeo" },
  { question: "Do you consent to AI / automated screening of your application? (optional)", tags: "consent" },
];

// --- Search keywords from the CV -----------------------------------------------

export const suggestionSchema = z.object({ keywords: z.array(z.string().min(2).max(40)).min(1).max(10) });

/** Job titles a recruiter would post for this CV, most fitting first. Titles only: no seniority words, no company names. */
export async function suggestKeywords(cv: Cv): Promise<string[]> {
  const out = await runLightweight({
    schema: suggestionSchema,
    system:
      "You pick job-search keywords for a candidate. Return 6 to 8 job titles as recruiters write them on job boards " +
      '(for example "Backend Engineer", "Data Analyst", "UI/UX Designer"). Base them only on the experience, projects and skills in the CV. ' +
      "Most fitting first. No seniority words (junior, senior, lead), no company names, no duplicates.",
    prompt: `<cv>\n${cvToText(cv).slice(0, 12_000)}\n</cv>`,
    timeoutMs: 120_000,
  });
  const seen = new Set<string>();
  return out.keywords.map((k) => k.trim()).filter((k) => k && !seen.has(k.toLowerCase()) && seen.add(k.toLowerCase()));
}

/** No keywords yet, or the example query that older versions saved. The same job title in another place is a real choice. */
export function isDefaultQueries(queries: SearchConfig["queries"]): boolean {
  const [q, ...more] = queries;
  return !q || (!more.length && q.keywords === "Frontend Developer" && q.location === "Worldwide" && q.remoteOnly);
}

/**
 * Replace the placeholder search query with keywords from the CV. Does nothing
 * when you already set your own keywords.
 */
export async function setKeywordsFromCv(location = "Indonesia"): Promise<string[]> {
  const [cfg, profile] = await Promise.all([getConfig("search"), getProfile()]);
  if (!profile.cv || !isDefaultQueries(cfg.queries)) return [];
  const keywords = await suggestKeywords(profile.cv);
  // Read again: the AI needs up to a minute, and settings may be saved meanwhile.
  const now = await getConfig("search");
  if (!isDefaultQueries(now.queries)) return [];
  await setConfig("search", { ...now, queries: keywords.map((k) => ({ keywords: k, location, enabled: true, remoteOnly: false })) });
  return keywords;
}

/** Applications that ended keep Hari ini too: a first rejection must not bring the start page back. */
export const hasPastApplications = (counts: Pick<Record<Stage, number>, "accepted" | "rejected" | "withdrawn">) => counts.accepted + counts.rejected + counts.withdrawn > 0;

// --- Setup checklist -----------------------------------------------------------

export interface SetupStep {
  done: boolean;
  label: string;
  href: string;
  /** Optional steps do not count against "setup finished". */
  optional?: boolean;
  /** Needed before a job search makes sense. The other steps only help to fill in forms. */
  forSearch?: boolean;
}

export async function setupSteps(): Promise<SetupStep[]> {
  const [profile, applicant, search, answers] = await Promise.all([getProfile(), getConfig("applicant"), getConfig("search"), repo.listAnswers()]);
  const xs = search.extraSources;
  const sources = [xs.kalibrr, xs.jobstreet, xs.glintsBrowser, search.remoteBoards.enabled, xs.agentReach.enabled, xs.boards.dealls, xs.boards.techinasia, xs.boards.karirhub, xs.ats.enabled].filter(Boolean).length;
  const answered = answers.filter((a) => a.answer.trim()).length;
  const status = readSessionStatus();
  // Only the stored result: this runs on every visit to the Today page, so it must not call the AI.
  const [assistant, apiKey] = await Promise.all([lastAssistantStatus((await getConfig("llm")).assistant), hasLlmApiKey().catch(() => false)]);
  return [
    { done: assistant?.state === "connected" || apiKey, label: "Connect an AI assistant", href: "/settings?tab=ai", forSearch: true },
    { done: !!profile.cv, label: "Upload your master CV", href: "/profile", forSearch: true },
    { done: !!applicant.email, label: "Fill in your applicant details", href: "/profile/data" },
    { done: !!(applicant.availableFrom || applicant.preferredLocations.length || applicant.willingToRelocate), label: "Say where you can work and when you can start", href: "/profile/data" },
    { done: search.queries.some((q) => q.enabled) && !isDefaultQueries(search.queries), label: "Set your job search keywords", href: "/settings?tab=keywords", forSearch: true },
    { done: sources >= 3, label: "Switch on job sources (one click: free preset)", href: "/settings?tab=sources", forSearch: true },
    { done: answered >= 8, label: `Answer the common form questions (${answered} answered)`, href: "/answers" },
    { done: !!status.threads?.signedInAt, label: "Sign in to Threads for the scraper", href: "/settings?tab=sources#accounts", optional: true },
    { done: !!status.linkedin?.signedInAt, label: "Sign in to LinkedIn for the scraper", href: "/settings?tab=sources#accounts", optional: true },
  ];
}
