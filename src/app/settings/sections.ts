/** Settings sidebar. Shared by the server page (?section=) and the client form. */
export const SECTIONS = [
  { key: "sources", label: "Job sources", hint: "LinkedIn, boards, Glints, Threads, web" },
  { key: "filters", label: "Filters", hint: "What gets skipped" },
  { key: "automation", label: "Automation", hint: "Schedule & thresholds" },
  { key: "ai", label: "AI models", hint: "API, models & instructions" },
  { key: "notify", label: "Notifications", hint: "Telegram" },
  { key: "tailoring", label: "CV tailoring", hint: "Portfolio & skills" },
] as const;
export type SectionKey = (typeof SECTIONS)[number]["key"];
