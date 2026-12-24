import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ listJobs: vi.fn(async (f: { scoreFrom?: number }): Promise<object[]> => (f.scoreFrom == null ? [] : [{ id: 1, title: "Backend Engineer", company: "Acme", score: 80, stage: "new", starred: 0 }])) }));
vi.mock("./repo", () => ({ listJobs: m.listJobs }));
vi.mock("./settings", () => ({
  getConfig: async (key: string) => (key === "automation" ? { shortlistMinScore: 70 } : { queries: [], extraSources: { keywords: [] }, remoteBoards: { keywords: [] }, maxYearsRequired: 3 }),
  getProfile: async () => ({ cv: null }),
}));

const { bestMatches } = await import("./best-matches");

it("leaves the jobs that the AI rated too low in the database: every page counts the matches", async () => {
  expect((await bestMatches()).jobs.map((j) => j.id)).toEqual([1]);
  expect(m.listJobs).toHaveBeenCalledWith(expect.objectContaining({ stages: ["new", "shortlisted"], scoreFrom: 70 }));
});
