import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ extraSkills: [] as string[] }));
vi.mock("../settings", () => ({ getConfig: async () => ({ portfolioDir: "", extraSkills: m.extraSkills }) }));
const { declaredSkills } = await import("./portfolio");

it("gives the ticked skills without a portfolio folder", async () => {
  expect(await declaredSkills()).toBe("");
  m.extraSkills = ["Terraform", " ", "Kafka"];
  expect(await declaredSkills()).toContain(">\nTerraform, Kafka\n</declared_skills>");
});
