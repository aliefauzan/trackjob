import { describe, expect, it, vi } from "vitest";
import { applicantConfigSchema } from "../config";
import type { AnswerRow } from "../types";
import { answerFor } from "./linkedin";

// The apply assistant drives a real browser; only the answer matching is unit-tested.
vi.mock("playwright", () => ({ chromium: {} }));
vi.mock("../auth", () => ({ currentOwnerId: vi.fn() }));
vi.mock("../db", () => ({ BROWSER_PROFILE_DIR: "/tmp/trackjob-test" }));
vi.mock("../settings", () => ({ getConfig: vi.fn() }));
vi.mock("../repo", () => ({ listAnswers: vi.fn(), upsertAnswer: vi.fn() }));

const applicant = applicantConfigSchema.parse({
  fullName: "Umar Muhdhor",
  email: "umar@example.com",
  phone: "+62 812 0000 0000",
  city: "Bali",
  linkedinUrl: "https://linkedin.com/in/umar",
  githubUrl: "https://github.com/umar",
  portfolioUrl: "https://umar.example.com",
  expectedSalary: "IDR 8,000,000",
  noticePeriod: "2 weeks",
  yearsOfExperience: "2",
  willingToRelocate: false,
  availableFrom: "Immediately",
  englishLevel: "Professional working proficiency",
});

const bank = (rows: Array<Partial<AnswerRow> & Pick<AnswerRow, "question" | "answer">>): AnswerRow[] =>
  rows.map((r, i) => ({ id: i + 1, tags: null, updated_at: "", ...r }));

describe("answerFor: built-in applicant facts", () => {
  it("fills contact details", () => {
    expect(answerFor("Mobile phone number", applicant, [])).toBe(applicant.phone);
    expect(answerFor("Email address", applicant, [])).toBe(applicant.email);
    expect(answerFor("First name", applicant, [])).toBe("Umar");
    expect(answerFor("Last name", applicant, [])).toBe("Muhdhor");
    expect(answerFor("Full name", applicant, [])).toBe("Umar Muhdhor");
  });

  it("fills links, location, salary and availability", () => {
    expect(answerFor("LinkedIn profile URL", applicant, [])).toBe(applicant.linkedinUrl);
    expect(answerFor("GitHub", applicant, [])).toBe(applicant.githubUrl);
    expect(answerFor("Portfolio website", applicant, [])).toBe(applicant.portfolioUrl);
    expect(answerFor("What city do you live in?", applicant, [])).toBe("Bali");
    expect(answerFor("Expected salary (IDR)", applicant, [])).toBe(applicant.expectedSalary);
    expect(answerFor("When can you start?", applicant, [])).toBe("Immediately");
    expect(answerFor("What is your English proficiency level?", applicant, [])).toBe(applicant.englishLevel);
  });

  it("understands Indonesian labels", () => {
    expect(answerFor("Nomor HP", applicant, [])).toBe(applicant.phone);
    expect(answerFor("Kota domisili", applicant, [])).toBe("Bali");
    expect(answerFor("Ekspektasi gaji", applicant, [])).toBe(applicant.expectedSalary);
  });

  it("answers relocation as Yes/No, not with the city", () => {
    expect(answerFor("Are you willing to relocate to Jakarta?", { ...applicant, willingToRelocate: true }, [])).toBe("Yes");
    // Not willing: the rule owns the question but has no value, so nothing is guessed from a later rule.
    expect(answerFor("Are you willing to relocate to Jakarta city?", applicant, [])).toBeNull();
  });
});

describe("answerFor: answer bank", () => {
  it("reuses a saved answer for the same question", () => {
    const rows = bank([{ question: "How many years of experience do you have with React?", answer: "1" }]);
    expect(answerFor("How many years of experience do you have with React?", applicant, rows)).toBe("1");
  });

  it("matches near-identical wording", () => {
    const rows = bank([{ question: "Do you have a valid work permit for Singapore?", answer: "No" }]);
    expect(answerFor("Do you have valid work permit for Singapore", applicant, rows)).toBe("No");
  });

  it("ignores unrelated and empty answers", () => {
    const rows = bank([
      { question: "What is your favourite framework?", answer: "SwiftUI" },
      { question: "Do you have a driver's licence?", answer: "" },
    ]);
    expect(answerFor("Do you have a driver's licence?", applicant, rows)).toBeNull();
    expect(answerFor("Describe your leadership style", applicant, rows)).toBeNull();
  });

  it("prefers the best-matching saved answer", () => {
    const rows = bank([
      { question: "Years of experience with Kotlin", answer: "0" },
      { question: "Years of experience with Swift", answer: "2" },
    ]);
    expect(answerFor("Years of experience with Swift", applicant, rows)).toBe("2");
  });

  it("falls back to total years for generic experience questions", () => {
    expect(answerFor("How many years of work experience do you have with Vue?", applicant, [])).toBe("2");
    expect(answerFor("How many years of work experience do you have with Vue?", { ...applicant, yearsOfExperience: "" }, [])).toBeNull();
  });
});
