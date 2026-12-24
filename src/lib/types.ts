import { z } from "zod";

// ---------------------------------------------------------------------------
// Pipeline stages
// ---------------------------------------------------------------------------

export const STAGES = [
  "new",
  "shortlisted",
  "ready",
  "applied",
  "screening",
  "assessment",
  "interview_hr",
  "interview_user",
  "interview_final",
  "offer",
  "accepted",
  "rejected",
  "withdrawn",
  "skipped",
] as const;
export type Stage = (typeof STAGES)[number];

/** One name per status, used everywhere (badges, menus, board columns, timeline). */
export const STAGE_LABEL: Record<Stage, string> = {
  new: "Baru",
  shortlisted: "Cocok",
  ready: "Siap dikirim",
  applied: "Nunggu balasan",
  screening: "Screening",
  assessment: "Tes",
  interview_hr: "Interview HR",
  interview_user: "Interview user",
  interview_final: "Interview akhir",
  offer: "Dapat offer",
  accepted: "Diterima",
  rejected: "Ditolak",
  withdrawn: "Mundur",
  skipped: "Dilewati",
};

/** Stages shown as columns on the tracker board (post-apply). */
export const TRACKER_STAGES: Stage[] = [
  "applied",
  "screening",
  "assessment",
  "interview_hr",
  "interview_user",
  "interview_final",
  "offer",
  "accepted",
  "rejected",
];

export const INTERVIEW_STAGES: Stage[] = [
  "screening",
  "assessment",
  "interview_hr",
  "interview_user",
  "interview_final",
];

export const ACTIVE_STAGES: Stage[] = [
  "applied",
  "screening",
  "assessment",
  "interview_hr",
  "interview_user",
  "interview_final",
  "offer",
];

// ---------------------------------------------------------------------------
// Master CV (structured). Single source of truth for every tailored CV.
// ---------------------------------------------------------------------------

export const experienceSchema = z.object({
  company: z.string(),
  title: z.string(),
  location: z.string().default(""),
  start: z.string().describe("e.g. 'Jan 2022'"),
  end: z.string().describe("e.g. 'Present' or 'Mar 2024'"),
  bullets: z.array(z.string()).default([]),
  tech: z.array(z.string()).default([]),
});

export const educationSchema = z.object({
  school: z.string(),
  degree: z.string().default(""),
  field: z.string().default(""),
  location: z.string().default(""),
  start: z.string().default(""),
  end: z.string().default(""),
  details: z.array(z.string()).default([]),
});

export const projectSchema = z.object({
  name: z.string(),
  url: z.string().default(""),
  description: z.string().default(""),
  bullets: z.array(z.string()).default([]),
  tech: z.array(z.string()).default([]),
});

export const skillGroupSchema = z.object({
  category: z.string(),
  items: z.array(z.string()),
});

export const cvSchema = z.object({
  name: z.string(),
  headline: z.string().default(""),
  contact: z
    .object({
      email: z.string().default(""),
      phone: z.string().default(""),
      location: z.string().default(""),
      links: z.array(z.object({ label: z.string(), url: z.string() })).default([]),
    })
    .default({ email: "", phone: "", location: "", links: [] }),
  summary: z.string().default(""),
  experience: z.array(experienceSchema).default([]),
  projects: z.array(projectSchema).default([]),
  education: z.array(educationSchema).default([]),
  skills: z.array(skillGroupSchema).default([]),
  certifications: z.array(z.string()).default([]),
  languages: z.array(z.string()).default([]),
  achievements: z.array(z.string()).default([]),
});
export type Cv = z.infer<typeof cvSchema>;

// ---------------------------------------------------------------------------
// LLM outputs
// ---------------------------------------------------------------------------

export const matchSchema = z.object({
  score: z.number().int().min(0).max(100),
  verdict: z.enum(["strong", "good", "stretch", "poor"]),
  summary: z.string(),
  matchedSkills: z.array(z.string()),
  missingSkills: z.array(z.string()),
  redFlags: z.array(z.string()),
  seniorityFit: z.enum(["under", "fit", "over", "unknown"]),
  language: z.enum(["en", "id"]),
});
export type Match = z.infer<typeof matchSchema>;

export const tailorSchema = z.object({
  cv: cvSchema,
  changes: z.array(z.string()),
  coverLetter: z.string(),
});
export type TailorResult = z.infer<typeof tailorSchema>;

export const prepSchema = z.object({
  company: z.object({
    overview: z.string(),
    products: z.array(z.string()),
    businessModel: z.string(),
    cultureAndValues: z.array(z.string()),
    recentNews: z.array(z.object({ title: z.string(), date: z.string(), url: z.string(), why: z.string() })),
    techStack: z.array(z.string()),
    competitors: z.array(z.string()),
    sources: z.array(z.string()),
  }),
  role: z.object({
    whatTheyNeed: z.string(),
    keyRequirements: z.array(z.string()),
    yourStrengths: z.array(z.string()),
    gapsAndHowToAddress: z.array(z.object({ gap: z.string(), approach: z.string() })),
  }),
  pitch: z.string(),
  likelyQuestions: z.array(
    z.object({
      question: z.string(),
      category: z.enum(["behavioral", "technical", "role", "company", "culture", "salary"]),
      whyTheyAsk: z.string(),
      suggestedAnswer: z.string(),
    }),
  ),
  questionsToAsk: z.array(z.string()),
  checklist: z.array(z.string()),
  salaryNotes: z.string(),
});
export type PrepPack = z.infer<typeof prepSchema>;

// ---------------------------------------------------------------------------
// DB row shapes
// ---------------------------------------------------------------------------

export type ApplyType = "easy_apply" | "external" | "unknown";

export interface JobRow {
  id: number;
  source: string;
  external_id: string;
  url: string;
  apply_type: ApplyType;
  title: string;
  company: string;
  company_url: string | null;
  company_logo: string | null;
  location: string | null;
  employment_type: string | null;
  seniority: string | null;
  industries: string | null;
  job_function: string | null;
  description_html: string | null;
  description_text: string | null;
  posted_at: string | null;
  applicants: string | null;
  salary: string | null;
  search_query: string | null;
  scraped_at: string;
  score: number | null;
  match_json: string | null;
  scored_at: string | null;
  filter_reason: string | null;
  stage: Stage;
  stage_updated_at: string;
  applied_at: string | null;
  interview_at: string | null;
  next_action_at: string | null;
  next_action_note: string | null;
  /** Link to the job's CV tab in the CV Google Doc: the CV that was actually sent. */
  cv_doc_url: string | null;
  cv_doc_label: string | null;
  notes: string | null;
  contact_name: string | null;
  contact_email: string | null;
  salary_offer: string | null;
  starred: number;
  /** Whose move it is. null = the rule in lib/turn.ts decides. */
  waiting_on: "me" | "them" | null;
  /** Short task for the card on Hari ini, at most 60 characters. */
  todo: string | null;
}

export const APPLY_STEPS = ["read", "cv", "form", "audit", "send"] as const;
export type ApplyStep = (typeof APPLY_STEPS)[number];
export const APPLY_STATUSES = ["working", "needs_you", "ready", "sent", "stopped", "failed"] as const;
export type ApplyStatus = (typeof APPLY_STATUSES)[number];

/** One assistant working on one application, reported through `pnpm tj apply`. */
export interface ApplyRun {
  id: number;
  job_id: number;
  assistant: "claude" | "codex" | "antigravity";
  step: ApplyStep;
  status: ApplyStatus;
  /** What the assistant needs from the user, in one sentence. */
  needs: string | null;
  form_url: string | null;
  answers: { question: string; answer: string }[];
  /** Form fields left empty on purpose, with the reason. */
  blanks: { question: string; reason: string }[];
  started_at: string;
  last_report_at: string;
}

/** One line per mail the assistant reports. Never the mail body. */
export interface MailItem {
  id: number;
  job_id: number | null;
  kind: "reply" | "draft";
  company: string;
  summary: string;
  url: string;
  needs_reply: boolean;
  done: boolean;
  mailed_at: string;
}

export interface DocumentRow {
  id: number;
  job_id: number;
  kind: "cv" | "cover_letter" | "message";
  title: string | null;
  content: string;
  changes_json: string | null;
  pdf_path: string | null;
  created_at: string;
  updated_at: string;
}

export interface ContactRow {
  id: number;
  job_id: number;
  name: string;
  title: string | null;
  relation: string;
  linkedin_url: string | null;
  profile_text: string | null;
  thread_json: string;
  suggestions_json: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventRow {
  id: number;
  job_id: number;
  type: "stage" | "note" | "system" | "interview";
  from_stage: string | null;
  to_stage: string | null;
  message: string | null;
  at: string;
}

export interface PrepRow {
  id: number;
  job_id: number;
  stage: string;
  content: string;
  checklist_done: string;
  created_at: string;
}

export type TaskType =
  | "pipeline"
  | "scrape"
  | "score"
  | "tailor"
  | "render_cv"
  | "prep"
  | "apply"
  | "parse_cv"
  | "message"
  | "outreach"
  | "hunt"
  | "hunt_source"
  | "refilter"
  | "enrich"
  | "signin";

export interface TaskRow {
  id: number;
  owner_id: string;
  type: TaskType;
  payload: string;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  progress: string | null;
  result: string | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
}

export interface AnswerRow {
  id: number;
  question: string;
  answer: string;
  tags: string | null;
  updated_at: string;
}
