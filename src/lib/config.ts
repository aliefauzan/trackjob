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
  /** Only remote roles for this query (overrides Workplace). Use with location "Worldwide", "Singapore", … */
  remoteOnly: z.boolean().default(false),
});

export const REMOTE_BOARDS = ["remotive", "remoteok", "himalayas", "weworkremotely"] as const;
export const BOARD_LABEL: Record<(typeof REMOTE_BOARDS)[number], string> = {
  remotive: "Remotive",
  remoteok: "Remote OK",
  himalayas: "Himalayas",
  weworkremotely: "We Work Remotely",
};

/** International remote job boards (public APIs/feeds, no login). */
export const remoteBoardsSchema = z.object({
  enabled: z.boolean().default(true),
  sources: z.array(z.enum(REMOTE_BOARDS)).default([...REMOTE_BOARDS]),
  /** Job must match one of these (title/tags). Empty = the keywords of your enabled search queries. */
  keywords: z.array(z.string()).default([]),
  /** Keep only roles whose location restriction mentions one of regionKeywords (or has none). */
  regionFilter: z.boolean().default(true),
  regionKeywords: z
    .array(z.string())
    .default(["Worldwide", "Anywhere", "Global", "Remote", "Asia", "APAC", "Indonesia", "Southeast Asia", "GMT+7", "UTC+7", "GMT+8", "UTC+8"]),
});

/**
 * Extra sources beyond LinkedIn and the remote boards. Indonesian boards use
 * public search APIs (free, no login). Glints and Threads go through the
 * Firecrawl CLI (paid credits, `firecrawl login` once). Web search goes
 * through the agent-reach CLI (Exa, no login).
 */
export const EXTRA_SOURCES = ["kalibrr", "jobstreet", "glints", "threads", "firecrawl", "agentreach", "linkedinpost", "reddit", "n8n", "greenhouse", "lever", "ashby", "dealls", "techinasia", "karirhub", "mycareersfuture"] as const;
export type ExtraSource = (typeof EXTRA_SOURCES)[number];
export const EXTRA_SOURCE_LABEL: Record<ExtraSource, string> = {
  kalibrr: "Kalibrr",
  jobstreet: "JobStreet",
  glints: "Glints",
  threads: "Threads",
  firecrawl: "Web (Firecrawl)",
  agentreach: "Web search",
  linkedinpost: "LinkedIn post",
  reddit: "Reddit",
  n8n: "n8n community",
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  dealls: "Dealls",
  techinasia: "Tech in Asia",
  karirhub: "Karirhub",
  mycareersfuture: "MyCareersFuture",
};

export const firecrawlSourceSchema = z.object({
  /** Glints search page per keyword, rendered by Firecrawl: 1 credit each. */
  glints: z.boolean().default(false),
  /** Firecrawl web search on threads.com per keyword, past week: 2 credits each. */
  threads: z.boolean().default(false),
  /** Extra Firecrawl web searches, past week, e.g. 'site:kalibrr.id "junior backend"'. 2 credits each. */
  webQueries: z.array(z.string()).default([]),
  /** Results per search (Firecrawl bills 2 credits per 10). */
  resultsPerSearch: z.number().int().min(1).max(20).default(10),
  /** Stop calling Firecrawl in a run once this many credits are spent. */
  maxCreditsPerRun: z.number().int().min(0).max(500).default(30),
  cliPath: z.string().default("firecrawl"),
});

export const agentReachSourceSchema = z.object({
  /** agent-reach `web search` (Exa). No login. Twitter/Reddit are left out on purpose: they need a burner login first. */
  enabled: z.boolean().default(false),
  /** Free-form searches. Empty = "<keyword> job opening Indonesia <year>" per keyword. */
  queries: z.array(z.string()).default([]),
  limit: z.number().int().min(1).max(30).default(10),
  cliPath: z.string().default("agent-reach"),
  /** General web searches ("queries" above). Off = Threads searches only. */
  web: z.boolean().default(true),
  /** Also search threads.com posts per keyword through the same free web search (no login). */
  threads: z.boolean().default(false),
});

/** Company career boards with a public JSON API. One request per company per run. */
export const ATS_KINDS = ["greenhouse", "lever", "ashby"] as const;
export const atsSourceSchema = z.object({
  enabled: z.boolean().default(false),
  /** `slug` is the board name in the careers URL, e.g. job-boards.greenhouse.io/<slug>, jobs.lever.co/<slug>, jobs.ashbyhq.com/<slug>. */
  companies: z.array(z.object({ ats: z.enum(ATS_KINDS), slug: z.string().min(1), name: z.string().default("") })).default([]),
  /** A board lists every office of the company: keep jobs whose location names one of these. Empty = keep all. */
  locationKeywords: z
    .array(z.string())
    .default(["Indonesia", "Jakarta", "Bali", "Singapore", "Malaysia", "Kuala Lumpur", "Remote", "APAC", "Asia", "Worldwide", "Anywhere", "Global"]),
});

/** Job boards with a public search API (free, no login), one request per keyword. */
export const boardsSourceSchema = z.object({
  dealls: z.boolean().default(false),
  techinasia: z.boolean().default(false),
  karirhub: z.boolean().default(false),
  mycareersfuture: z.boolean().default(false),
});

/**
 * When a source is rate limited or blocked (LinkedIn HTTP 429, the free Threads
 * search out of quota), search again in TrackJob's own browser profile with your
 * login (`pnpm signin <site>`, once). Read-only, a few pages per run.
 */
export const sessionFallbackSchema = z.object({
  threads: z.boolean().default(true),
  linkedin: z.boolean().default(true),
  /** Search pages opened per site in one run. */
  maxSearches: z.number().int().min(1).max(40).default(12),
});

export const extraSourcesSchema = z.object({
  kalibrr: z.boolean().default(false),
  jobstreet: z.boolean().default(false),
  /** Glints search pages opened in headless Chrome on this machine. Free, slower (a few seconds per keyword). */
  glintsBrowser: z.boolean().default(false),
  /** Keywords for these sources. Empty = the keywords of your enabled search queries. */
  keywords: z.array(z.string()).default([]),
  firecrawl: firecrawlSourceSchema.default(firecrawlSourceSchema.parse({})),
  agentReach: agentReachSourceSchema.default(agentReachSourceSchema.parse({})),
  /**
   * "Looking for a developer, comment or message me" posts from founders and
   * clients: LinkedIn posts and Reddit [Hiring] posts (free web search), and the
   * n8n community's job board (public JSON). Mostly freelance and contract work.
   */
  gigs: z.boolean().default(false),
  ats: atsSourceSchema.default(atsSourceSchema.parse({})),
  boards: boardsSourceSchema.default(boardsSourceSchema.parse({})),
  sessionFallback: sessionFallbackSchema.default(sessionFallbackSchema.parse({})),
});

/** LinkedIn's "Seniority level" values, keyed like experienceLevels. */
export const SENIORITY_LABEL = {
  internship: "Internship",
  entry: "Entry level",
  associate: "Associate",
  mid_senior: "Mid-Senior level",
  director: "Director",
  executive: "Executive",
} as const;
export type SeniorityKey = keyof typeof SENIORITY_LABEL;
const SENIORITY_KEYS = Object.keys(SENIORITY_LABEL) as [SeniorityKey, ...SeniorityKey[]];

export const searchConfigSchema = z.object({
  /** Empty until the user picks: an example query would search for a job nobody asked for. */
  queries: z.array(searchQuerySchema).default([]),
  /** LinkedIn f_TPR window. */
  postedWithin: z.enum(["day", "week", "month", "any"]).default("week"),
  /** LinkedIn f_TPR in hours (1, 6, 12…). When set, it replaces postedWithin for LinkedIn. */
  postedWithinHours: z.number().int().positive().optional(),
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
  /**
   * Job is dropped when its description asks for more years of experience than this
   * ("3+ years", "minimal 3 tahun"). Checked before scoring, so it costs no LLM calls. 0 = off.
   */
  maxYearsRequired: z.number().int().min(0).max(15).default(0),
  /**
   * Jobs still in New/Shortlisted whose posting is older than this many days are moved
   * to Skipped at the start of every run (and never scored). 0 = keep forever.
   */
  maxJobAgeDays: z.number().int().min(0).max(90).default(7),
  /** Job is dropped when the posting's seniority is one of these. LinkedIn's own filter lets many through. */
  excludeSeniority: z.array(z.enum(SENIORITY_KEYS)).default([]),
  remoteBoards: remoteBoardsSchema.default(remoteBoardsSchema.parse({})),
  extraSources: extraSourcesSchema.default(extraSourcesSchema.parse({})),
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
  /** Generate an interview prep pack automatically when a job enters an interview stage. */
  autoPrepOnInterview: z.boolean().default(true),
  /** Flag applications with no update after N days for a follow-up. */
  followUpAfterDays: z.number().int().min(1).max(60).default(7),
  /** Delay between LinkedIn requests, ms. Keep ≥ 1000 to stay polite. */
  requestDelayMs: z.number().int().min(500).max(10000).default(1500),
});

/** Command-line assistants TrackJob can work with. Names and commands: `llm/assistant-info.ts`. */
export const ASSISTANT_IDS = ["claude", "codex", "antigravity"] as const;
export type AssistantId = (typeof ASSISTANT_IDS)[number];

/** Path or name of a program. An emptied field means the usual name again. */
const program = (name: string) => z.string().trim().default(name).transform((v) => v || name);

/** Model per kind of work. Empty = the CLI's own default. */
const assistantModelsSchema = z.object({ light: z.string().trim().default(""), writing: z.string().trim().default("") });
const noModels = assistantModelsSchema.parse({});

export const llmConfigSchema = z.object({
  /** The assistant that does the AI work when a provider below is "assistant". */
  assistant: z.enum(ASSISTANT_IDS).default("claude"),
  /** Path/name of the Claude Code CLI. It uses whatever auth it has (your subscription login, or ANTHROPIC_API_KEY). */
  cliPath: program("claude"),
  codexCliPath: program("codex"),
  antigravityCliPath: program("agy"),
  /** Models for Codex and Antigravity. Claude keeps its own two fields: scoringModel and writingModel. */
  assistantModels: z
    .object({ codex: assistantModelsSchema.default(noModels), antigravity: assistantModelsSchema.default(noModels) })
    .default({ codex: noModels, antigravity: noModels }),
  /**
   * Ignore ~/.claude/settings.json (its env block can point the CLI at an API
   * gateway/token instead of your subscription login). Keep on unless you
   * deliberately want TrackJob to use those settings.
   */
  ignoreUserSettings: z.boolean().default(true),
  /** Claude model alias or id used for scoring (cheap, many calls). */
  scoringModel: z.string().default("haiku"),
  /** Run lightweight, high-volume tasks through the assistant or an OpenAI-compatible API. */
  lightweightProvider: z.preprocess(
    (value) => (value === "claude" ? "assistant" : value),
    z.enum(["assistant", "openai_compatible"]).default("assistant"),
  ),
  /** Base URL that exposes POST /chat/completions. Works with OpenAI and compatible providers. */
  lightweightApiBaseUrl: z.string().url().default("https://api.openai.com/v1"),
  /** Exact provider model id used for scoring and short messages. */
  lightweightApiModel: z.string().trim().min(1).default("gpt-5-nano"),
  /** Run CV parsing/writing and research through the assistant or an OpenAI-compatible Responses API. */
  writingProvider: z.preprocess(
    (value) => (value === "openai" ? "openai_compatible" : value === "claude" ? "assistant" : value),
    z.enum(["assistant", "openai_compatible"]).default("assistant"),
  ),
  /** Claude model alias/id used for CV tailoring, cover letters, and prep packs. */
  writingModel: z.string().default("sonnet"),
  /** Provider base URL. Must expose POST /responses. */
  writingApiBaseUrl: z.string().url().default("https://api.openai.com/v1"),
  /** Exact provider model id used for CV parsing/writing and research. */
  writingApiModel: z.string().trim().min(1).default("gpt-5.2"),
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
  /** Open to moving for an onsite role. Scoring stops penalising onsite roles in other cities when true. */
  willingToRelocate: z.boolean().default(false),
  /** Cities/regions you'd happily work in (besides `city`). */
  preferredLocations: z.array(z.string()).default([]),
  /** When you can start, e.g. "Immediately" or "January 2027". */
  availableFrom: z.string().default(""),
  /** e.g. "Professional working proficiency (IELTS 7.0)". */
  englishLevel: z.string().default(""),
});

export const tailoringConfigSchema = z.object({
  /**
   * Repo that holds the `job-apply-cv` skill (.claude/skills/job-apply-cv) and
   * its src/data. Set → CVs are built from that content library in the CV2
   * layout and verified for requirement coverage. Empty → tailor the master CV.
   */
  portfolioDir: z.string().default(""),
  /**
   * Skills you have that the portfolio doesn't show yet. Scoring counts them, and
   * tailoring may list them under Technical Skills (never as invented bullets).
   */
  extraSkills: z.array(z.string()).default([]),
  /** Fix-up rounds when the coverage check fails (missing keywords, over page limit). */
  maxRevisions: z.number().int().min(0).max(5).default(3),
  /** Where the CV you send lives: a tab in your CV Google Doc (made by the assistant), or a PDF TrackJob makes. */
  cvHome: z.enum(["docs", "pdf"]).default("pdf"),
  /** Link to that Google Doc, copied with the tab of the full CV open (?tab=…). Empty: CV_DOC_URL in .env.local. */
  cvDocUrl: z.string().max(500).default(""),
});

/** What the assistant last saw in the CV Google Doc. TrackJob itself cannot open it. */
export const cvDocsConfigSchema = z.object({
  tabs: z.number().int().min(0).default(0),
  /** Parent tabs, one per kind of role, with the CV tabs inside. */
  groups: z.array(z.object({ name: z.string(), cvs: z.array(z.string()).default([]) })).default([]),
  /** CVs that are written but do not fit in the doc yet. */
  waiting: z.array(z.string()).default([]),
  reportedAt: z.string().nullable().default(null),
});
export type CvDocsConfig = z.infer<typeof cvDocsConfigSchema>;
/** Google Docs allows 100 tabs in one doc; warn a little earlier. */
export const DOCS_TAB_LIMIT = 100;
export const DOCS_TAB_WARN = 95;

export const configSchemas = {
  cv_docs: cvDocsConfigSchema,
  search: searchConfigSchema,
  automation: automationConfigSchema,
  llm: llmConfigSchema,
  applicant: applicantConfigSchema,
  tailoring: tailoringConfigSchema,
} as const;

export type SearchConfig = z.infer<typeof searchConfigSchema>;
export type RemoteBoardsConfig = z.infer<typeof remoteBoardsSchema>;
export type RemoteBoard = (typeof REMOTE_BOARDS)[number];
export type ExtraSourcesConfig = z.infer<typeof extraSourcesSchema>;

/** Display name for a job's `source` column. */
/** Sources that are not a site with a name of its own, in the app's words. */
const SOURCE_NAME: Record<string, string> = { linkedin: "LinkedIn", agentreach: "Pencarian web", web: "Pencarian web", firecrawl: "Pencarian web (Firecrawl)", linkedinpost: "Postingan LinkedIn", n8n: "Forum n8n", manual: "Ditambah manual", duet: "Claude Duet" };

export function sourceLabel(source: string): string {
  return (
    SOURCE_NAME[source] ??
    (BOARD_LABEL as Record<string, string>)[source] ??
    (EXTRA_SOURCE_LABEL as Record<string, string>)[source] ??
    source.charAt(0).toUpperCase() + source.slice(1)
  );
}
export type AutomationConfig = z.infer<typeof automationConfigSchema>;
export type LlmConfig = z.infer<typeof llmConfigSchema>;
export type ApplicantConfig = z.infer<typeof applicantConfigSchema>;
export type TailoringConfig = z.infer<typeof tailoringConfigSchema>;
export type ConfigKey = keyof typeof configSchemas;
export type ConfigOf<K extends ConfigKey> = z.infer<(typeof configSchemas)[K]>;

/**
 * Reads a stored config. A value that is no longer allowed (older version, edited by hand) falls back to
 * its own default. Without this one bad number would silently reset the whole section, and the next Save
 * would write that reset over your keywords.
 */
export function readConfig<K extends ConfigKey>(key: K, stored: unknown): ConfigOf<K> {
  const schema = configSchemas[key];
  const root: unknown = stored && typeof stored === "object" && !Array.isArray(stored) ? structuredClone(stored) : {};
  // Each round removes one value, or its parent when the value was missing. The limit is only a safety net.
  for (let i = 0; i < 500; i++) {
    const parsed = schema.safeParse(root);
    if (parsed.success) return parsed.data as ConfigOf<K>;
    if (!dropAt(root, parsed.error.issues[0].path)) break;
  }
  return schema.parse({}) as ConfigOf<K>;
}

/** Removes the value at `path`, or the nearest parent that exists. False when there is nothing to remove. */
function dropAt(root: unknown, path: PropertyKey[]): boolean {
  for (let end = path.length; end > 0; end--) {
    const parent = path.slice(0, end - 1).reduce<unknown>((at, name) => (at as Record<PropertyKey, unknown> | undefined)?.[name], root);
    const name = path[end - 1];
    if (!parent || typeof parent !== "object" || (parent as Record<PropertyKey, unknown>)[name] === undefined) continue;
    if (Array.isArray(parent)) parent.splice(Number(name), 1);
    else delete (parent as Record<PropertyKey, unknown>)[name];
    return true;
  }
  return false;
}

/**
 * The edits made between `base` and `value`, applied to `current`. The settings pages save whole sections,
 * and several pages, tabs and commands share one: only what you changed may replace what is stored now.
 */
export function mergeEdits<T>(base: T, value: T, current: T): T {
  if (isPlain(base) && isPlain(value) && isPlain(current)) {
    const names = new Set([...Object.keys(current), ...Object.keys(value), ...Object.keys(base)]);
    return Object.fromEntries([...names].map((n) => [n, mergeEdits(base[n], value[n], current[n])])) as T;
  }
  if (JSON.stringify(base) === JSON.stringify(value)) return current;
  return Array.isArray(base) && Array.isArray(value) && Array.isArray(current) ? (mergeLists(base, value, current) as T) : value;
}

/** What an entry of a list is called: its text, or the texts of a keyword or a company. Its switch can change. "Remote aja" is another keyword. */
const entryKey = (x: unknown) => JSON.stringify(isPlain(x) ? Object.entries(x).filter(([k, v]) => typeof v === "string" || k === "remoteOnly") : x);

/** A company added here and one added in another tab are both in the list; one that was removed there stays away. */
function mergeLists(base: unknown[], value: unknown[], current: unknown[]): unknown[] {
  const byKey = (list: unknown[]) => new Map(list.map((x) => [entryKey(x), x]));
  const [was, now, mine] = [base, current, value].map(byKey);
  return [
    ...value.flatMap((x) => {
      const key = entryKey(x);
      return !was.has(key) ? [x] : now.has(key) ? [mergeEdits(was.get(key), x, now.get(key))] : [];
    }),
    ...current.filter((x) => !was.has(entryKey(x)) && !mine.has(entryKey(x))),
  ];
}
const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
