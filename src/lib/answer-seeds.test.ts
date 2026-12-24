import { expect, it, vi } from "vitest";
import { applicantConfigSchema } from "./config";

const m = vi.hoisted(() => ({ answers: [] as { question: string; answer: string }[] }));
vi.mock("./repo", () => ({ listAnswers: async () => m.answers }));
vi.mock("./settings", () => ({ getConfig: async () => applicantConfigSchema.parse({ city: "Denpasar", expectedSalary: "12000000", yearsOfExperience: "2", availableFrom: "Now" }) }));

const { answerSeeds } = await import("./answer-seeds");

it("offers only what the Answer Bank does not answer yet, also in other words", async () => {
  expect((await answerSeeds()).map((s) => s.question)).toHaveLength(5);
  m.answers = [
    { question: "What is your expected monthly salary (IDR)?", answer: "12000000" },
    { question: "How many years of professional work experience do you have?", answer: "2 years" },
    { question: "When can you start?", answer: "" },
  ];
  expect((await answerSeeds()).map((s) => s.question)).toEqual(["Are you willing to relocate?", "Where are you currently based?", "When can you start?"]);
});
