import { expect, it, vi } from "vitest";
import { applicantConfigSchema } from "./config";

const m = vi.hoisted(() => ({ answers: [] as object[], upsertAnswer: vi.fn() }));
vi.mock("./repo", () => ({ listAnswers: async () => m.answers, upsertAnswer: m.upsertAnswer }));
vi.mock("./settings", () => ({ getConfig: async () => applicantConfigSchema.parse({ city: "Denpasar", expectedSalary: "12000000", yearsOfExperience: "2", availableFrom: "Now" }) }));

const { answerSeeds, followApplicant } = await import("./answer-seeds");

it("offers only what the Answer Bank does not answer yet, also in other words", async () => {
  expect((await answerSeeds()).map((s) => s.question)).toHaveLength(5);
  m.answers = [
    { question: "What is your expected monthly salary (IDR)?", answer: "12000000" },
    { question: "How many years of professional work experience do you have?", answer: "2 years" },
    { question: "When can you start?", answer: "" },
  ];
  expect((await answerSeeds()).map((s) => s.question)).toEqual(["Are you willing to relocate?", "Where are you currently based?", "When can you start?"]);
});

it("changes a copied answer together with Data diri, and leaves the user's own words", async () => {
  m.answers = [
    { id: 1, question: "What is your expected salary?", answer: "12000000", tags: "profile" },
    { id: 2, question: "What is your notice period?", answer: "One month, but we can talk", tags: "profile" },
    { id: 3, question: "Where are you currently based?", answer: "Denpasar", tags: "profile" },
  ];
  const before = applicantConfigSchema.parse({ city: "Denpasar", expectedSalary: "12000000", noticePeriod: "1 month" });
  await followApplicant(before, { ...before, expectedSalary: "15000000", noticePeriod: "None", city: "" });
  expect(m.upsertAnswer.mock.calls).toEqual([[{ id: 1, question: "What is your expected salary?", answer: "15000000", tags: "profile" }]]);
});
