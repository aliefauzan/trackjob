import * as repo from "./repo";
import { safeJson } from "./settings";

/** Skills close to a web / mobile / backend stack, offered in Settings to pick from. */
export const COMMON_SKILLS = [
  "HTML", "CSS", "JavaScript", "TypeScript", "React", "Next.js", "Vue.js", "Tailwind CSS", "Bootstrap", "Sass",
  "Redux", "Zustand", "Responsive design", "Node.js", "Express.js", "NestJS", "PHP", "Laravel", "Python", "FastAPI",
  "Django", "Flask", "Java", "Kotlin", "Swift", "SwiftUI", "Dart", "Flutter", "React Native", "REST API",
  "GraphQL", "WebSocket", "SQL", "PostgreSQL", "MySQL", "SQLite", "MongoDB", "NoSQL", "Redis", "Firebase",
  "Supabase", "Prisma", "Docker", "Linux", "Nginx", "Git", "GitHub Actions", "CI/CD", "Vercel", "Google Cloud",
  "AWS", "Unit testing", "Jest", "Vitest", "Playwright", "Postman", "Swagger / OpenAPI", "OOP", "MVC", "MVVM",
  "Clean Architecture", "Agile / Scrum", "Jira", "Figma", "UI/UX Design", "SEO",
];

/** Requirement phrases that aren't skills you can tick (years, location, seniority…). */
const NOT_A_SKILL =
  /\d|year|experience|onsite|on-site|availability|presence|relocat|fluency|english|bahasa|production|senior|mid-|junior|domain|depth|evidence|at scale|level|leadership|explicit|commercial|professional|degree|portfolio|\(not /i;

/** Skills scored jobs list as missing, most requested first. */
export async function requestedSkills(limit = 60): Promise<{ name: string; count: number }[]> {
  const rows = (await repo.listJobs({ limit: 5000 })).filter((job) => job.match_json);
  const counts = new Map<string, { name: string; count: number }>();
  for (const { match_json } of rows) {
    const missing = (safeJson(match_json) as { missingSkills?: string[] } | null)?.missingSkills ?? [];
    for (const raw of new Set(missing.map((s) => s.trim()))) {
      if (!raw || raw.length > 32 || NOT_A_SKILL.test(raw)) continue;
      const key = raw.toLowerCase();
      const hit = counts.get(key) ?? { name: raw, count: 0 };
      hit.count++;
      counts.set(key, hit);
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, limit);
}
