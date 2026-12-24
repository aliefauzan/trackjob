import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ city: "", queries: [] as object[], waitingVacancies: vi.fn(async (): Promise<object[]> => []), listJobs: vi.fn(async (f: { scoreFrom?: number }): Promise<object[]> => (f.scoreFrom == null ? [] : [{ id: 1, title: "Backend Engineer", company: "Acme", score: 80, stage: "new", starred: 0 }])) }));
vi.mock("./repo", () => ({ listJobs: m.listJobs, waitingVacancies: m.waitingVacancies }));
vi.mock("./settings", () => ({
  getConfig: async (key: string) => (key === "automation" ? { shortlistMinScore: 70 } : key === "applicant" ? { city: m.city } : { queries: m.queries, extraSources: { keywords: [] }, remoteBoards: { keywords: [] }, maxYearsRequired: 3 }),
  getProfile: async () => ({ cv: null }),
}));

const { bestMatches, fitContext } = await import("./best-matches");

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

it("a search or a home in one Indonesian city makes the whole country home", async () => {
  m.queries = [{ keywords: "Backend Engineer", location: "Jakarta", enabled: true, remoteOnly: false }];
  expect((await fitContext()).home).toEqual(expect.arrayContaining(["jakarta", "bandung"]));
  m.queries = [];
  expect((await fitContext()).home).toEqual([]);
  m.city = "Surabaya";
  expect((await fitContext()).home).toEqual(expect.arrayContaining(["surabaya", "indonesia"]));
  // Districts and addresses are how people write it.
  for (const city of ["Jakarta Selatan", "Kuta, Bali"]) {
    m.city = city;
    expect((await fitContext()).home).toEqual(expect.arrayContaining(["bandung", "lampung", "sumatera"]));
  }
  m.city = "Solothurn, Switzerland";
  expect((await fitContext()).home).toEqual(["solothurn"]);
});
