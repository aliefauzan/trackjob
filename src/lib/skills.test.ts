import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");
const at = (p: string) => path.join(root, p);

describe.each(["job-hunt", "job-day"])("skill %s", (name) => {
  it("is written once in .agents/skills and linked for Claude Code", () => {
    expect(fs.existsSync(at(`.agents/skills/${name}/SKILL.md`))).toBe(true);
    expect(fs.realpathSync(at(`.claude/skills/${name}`))).toBe(fs.realpathSync(at(`.agents/skills/${name}`)));
    // A relative link, so it also works in another clone.
    expect(path.isAbsolute(fs.readlinkSync(at(`.claude/skills/${name}`)))).toBe(false);
  });

  it("speaks to every assistant and keeps the safety rules", () => {
    const text = fs.readFileSync(at(`.agents/skills/${name}/SKILL.md`), "utf8");
    expect(text).not.toMatch(/Claude CLI|claude auth login/);
    expect(text.replace(/Claude Duet/g, "")).not.toMatch(/\bClaude\b/);
    expect(text).toContain("The assistant never submits it.");
    expect(text).toContain("Never type a password");
  });
});
