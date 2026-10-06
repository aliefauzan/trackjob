import { z } from "zod";

/**
 * Everything the user can tune lives here. Stored as JSON in the `settings`
 * table and edited from /settings, so changes apply on the next worker run
 * without restarting anything.
 */

export const searchQuerySchema = z.object({
  keywords: z.string().min(1),
  location: z.string().default("Indonesia"),
  enabled: z.boolean().default(true),
});

export const searchConfigSchema = z.object({
  queries: z.array(searchQuerySchema).default([
    { keywords: "Frontend Developer", location: "Indonesia", enabled: true },
  ]),
  /** LinkedIn f_TPR window. */
  postedWithin: z.enum(["day", "week", "month", "any"]).default("week"),
  /** LinkedIn f_WT: onsite=1, remote=2, hybrid=3. Empty = all. */
  workplace: z.array(z.enum(["onsite", "remote", "hybrid"])).default([]),
  /** LinkedIn f_E. Empty = all. */
  experienceLevels: z
    .array(z.enum(["internship", "entry", "associate", "mid_senior", "director", "executive"]))
    .default([]),
  /** LinkedIn f_JT. Empty = all. */
  jobTypes: z
    .array(z.enum(["full_time", "part_time", "contract", "temporary", "internship"]))
    .default([]),
  easyApplyOnly: z.boolean().default(false),
  maxPagesPerQuery: z.number().int().min(1).max(10).default(3),
  /** Job is dropped if its title contains any of these (case-insensitive). */
  excludeTitleKeywords: z.array(z.string()).default([]),
  /** Job is dropped if its description contains any of these. */
  excludeDescriptionKeywords: z.array(z.string()).default([]),
  /** Job is dropped unless title+description contains at least one of these. Empty = no check. */
  requireAnyKeywords: z.array(z.string()).default([]),
  excludeCompanies: z.array(z.string()).default([]),
});

export const automationConfigSchema = z.object({
  /** Run the scheduled scrape → score → tailor pipeline. */
  enabled: z.boolean().default(false),
  /** Cron expression (croner syntax) for the scheduled pipeline. */
  cron: z.string().default("0 8,13,19 * * *"),
  autoScore: z.boolean().default(true),
  /** Score ≥ this → stage "shortlisted". */
  shortlistMinScore: z.number().int().min(0).max(100).default(60),
  /** Score ≥ this → auto-generate tailored CV + cover letter (lands in approval queue). */
  autoTailorMinScore: z.number().int().min(0).max(100).default(75),
  /** Cap on LLM tailoring per pipeline run (protects your subscription quota). */
  maxTailorPerRun: z.number().int().min(0).max(50).default(5),
  /** Cap on how many apply sessions you can launch per day. */
  dailyApplyLimit: z.number().int().min(1).max(100).default(15),
  /** Generate an interview prep pack automatically when a job enters an interview stage. */
  autoPrepOnInterview: z.boolean().default(true),
  /** Flag applications with no update after N days for a follow-up. */
  followUpAfterDays: z.number().int().min(1).max(60).default(7),
  /** Delay between LinkedIn requests, ms. Keep ≥ 1000 to stay polite. */
  requestDelayMs: z.number().int().min(500).max(10000).default(1500),
});

export const llmConfigSchema = z.object({
  /** Path/name of the Claude Code CLI. It uses whatever auth it has (your subscription login, or ANTHROPIC_API_KEY). */
  cliPath: z.string().default("claude"),
  /**
   * Ignore ~/.claude/settings.json (its env block can point the CLI at an API
   * gateway/token instead of your subscription login). Keep on unless you
   * deliberately want TrackJob to use those settings.
   */
  ignoreUserSettings: z.boolean().default(true),
  /** Model alias or id used for scoring (cheap, many calls). */
  scoringModel: z.string().default("haiku"),
  /** Model used for CV tailoring, cover letters, prep packs. */
  writingModel: z.string().default("sonnet"),
  /** Language for generated documents. auto = follow the job posting's language. */
  documentLanguage: z.enum(["auto", "en", "id"]).default("auto"),
  /** Free-form guidance applied to every generated document (tone, things to always mention, etc). */
  extraInstructions: z.string().default(""),
});

export const applicantConfigSchema = z.object({
  fullName: z.string().default(""),
  email: z.string().default(""),
  phone: z.string().default(""),
  city: z.string().default(""),
  linkedinUrl: z.string().default(""),
  githubUrl: z.string().default(""),
  portfolioUrl: z.string().default(""),
  expectedSalary: z.string().default(""),
  noticePeriod: z.string().default(""),
  yearsOfExperience: z.string().default(""),
});

export const configSchemas = {
  search: searchConfigSchema,
  automation: automationConfigSchema,
  llm: llmConfigSchema,
  applicant: applicantConfigSchema,
} as const;

export type SearchConfig = z.infer<typeof searchConfigSchema>;
export type AutomationConfig = z.infer<typeof automationConfigSchema>;
export type LlmConfig = z.infer<typeof llmConfigSchema>;
export type ApplicantConfig = z.infer<typeof applicantConfigSchema>;
export type ConfigKey = keyof typeof configSchemas;
export type ConfigOf<K extends ConfigKey> = z.infer<(typeof configSchemas)[K]>;
