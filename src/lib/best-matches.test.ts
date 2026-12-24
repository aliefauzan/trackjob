import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ waitingVacancies: vi.fn(async (): Promise<object[]> => []), listJobs: vi.fn(async (f: { scoreFrom?: number }): Promise<object[]> => (f.scoreFrom == null ? [] : [{ id: 1, title: "Backend Engineer", company: "Acme", score: 80, stage: "new", starred: 0 }])) }));
vi.mock("./repo", () => ({ listJobs: m.listJobs, waitingVacancies: m.waitingVacancies }));
vi.mock("./settings", () => ({
  getConfig: async (key: string) => (key === "automation" ? { shortlistMinScore: 70 } : { queries: [], extraSources: { keywords: [] }, remoteBoards: { keywords: [] }, maxYearsRequired: 3 }),
  getProfile: async () => ({ cv: null }),
}));

const { bestMatches } = await import("./best-matches");

it("leaves the jobs that the AI rated too low in the database: every page counts the matches", async () => {
  expect((await bestMatches()).jobs.map((j) => j.id)).toEqual([1]);
  expect(m.listJobs).toHaveBeenCalledWith(expect.objectContaining({ stages: ["new", "shortlisted"], scoreFrom: 70 }));
});

it("shows a vacancy that two sites carry once", async () => {
  const row = { title: "Backend Engineer", company: "Acme", location: "Jakarta", score: 80, stage: "new", starred: 0, text_length: 900 };
  const rows = [{ ...row, id: 1, source: "linkedin" }, { ...row, id: 2, source: "kalibrr", company: "PT Acme" }];
  m.waitingVacancies.mockResolvedValueOnce(rows);
  m.listJobs.mockImplementation(async (f) => (f.scoreFrom == null ? [] : rows));
  expect((await bestMatches("acme")).jobs.map((j) => j.id)).toEqual([2]);
});
