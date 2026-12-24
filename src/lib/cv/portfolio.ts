import fs from "node:fs";
import path from "node:path";
import { getConfig } from "../settings";

/**
 * Reads the `job-apply-cv` skill's assets straight from the Portfolio_V3 repo,
 * so updating the content library there is picked up on the next tailoring run.
 */

const SKILL_DIR = path.join(".claude", "skills", "job-apply-cv");
/** classic.json is the old Google Docs layout; the skill only uses it on request. */
export const BASE_EXAMPLES = ["general", "ai_automation", "ai_engineer", "software_developer", "data_analyst"] as const;
export type BaseExample = (typeof BASE_EXAMPLES)[number];

export interface PortfolioAssets {
  root: string;
  /** Project data the model may Read when the library lacks a fact. */
  dataDir: string;
  library: string;
  examples: Record<BaseExample, string>;
  /** Skill names from src/data/skills.json. */
  skills: string[];
  /** Settings → CV tailoring → skills not shown in the portfolio. */
  extraSkills: string[];
}

/** null when no portfolio is configured (TrackJob then falls back to master-CV tailoring). */
export async function loadPortfolio(): Promise<PortfolioAssets | null> {
  const cfg = await getConfig("tailoring");
  const root = cfg.portfolioDir.trim();
  if (!root) return null;
  const skill = path.join(root, SKILL_DIR);
  const libPath = path.join(skill, "assets", "content-library.json");
  if (!fs.existsSync(libPath)) {
    throw new Error(`job-apply-cv skill not found: ${libPath} is missing. Check Settings → CV tailoring → Portfolio folder.`);
  }
  const read = (p: string) => {
    const text = fs.readFileSync(p, "utf8");
    JSON.parse(text); // fail early on a broken asset, not inside the prompt
    return text;
  };
  const examples = {} as Record<BaseExample, string>;
  for (const name of BASE_EXAMPLES) examples[name] = read(path.join(skill, "assets", "examples", `${name}.json`));
  const dataDir = path.join(root, "src", "data");
  const skillsPath = path.join(dataDir, "skills.json");
  const skills = fs.existsSync(skillsPath)
    ? ((JSON.parse(fs.readFileSync(skillsPath, "utf8")).items ?? []) as { name?: string }[]).map((i) => i.name ?? "").filter(Boolean)
    : [];
  return { root, dataDir, library: read(libPath), examples, skills, extraSkills: declared(cfg) };
}

const declared = (cfg: { extraSkills: string[] }) => cfg.extraSkills.filter((x) => x.trim());

/** Pengaturan → Asisten AI → "Skill lain yang lo punya", for a CV that comes from the master CV. */
export async function declaredSkills(): Promise<string> {
  return declaredSkillsBlock({ extraSkills: declared(await getConfig("tailoring")) });
}

/** What the candidate can prove, as prompt text: content library + skill lists. */
export function portfolioEvidence(assets: PortfolioAssets): string {
  return [
    `<content_library>\n${assets.library}\n</content_library>`,
    assets.skills.length && `<portfolio_skills>\n${assets.skills.join(", ")}\n</portfolio_skills>`,
    declaredSkillsBlock(assets),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function declaredSkillsBlock(assets: Pick<PortfolioAssets, "extraSkills">): string {
  return assets.extraSkills.length
    ? `<declared_skills note="The candidate personally confirms these skills; they are not yet shown in the evidence.">\n${assets.extraSkills.join(", ")}\n</declared_skills>`
    : "";
}
