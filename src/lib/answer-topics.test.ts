import { describe, expect, it } from "vitest";
import { groupAnswers, openQuestions, questionName, sameQuestion, topicOf } from "./answer-topics";
import { STARTER_QUESTIONS } from "./onboarding";

describe("topicOf", () => {
  it.each([
    ["Are you legally authorized to work in Indonesia?", null, "location"],
    ["Will you now or in the future require visa sponsorship?", null, "location"],
    ["Where are you currently based?", null, "location"],
    ["What is your expected monthly salary (IDR)?", null, "salary"],
    ["What is your expected monthly salary (USD) for a remote role?", null, "salary"],
    ["When can you start?", null, "salary"],
    ["What is your notice period?", null, "salary"],
    ["What is your GPA?", null, "background"],
    ["How many years of experience do you have with React?", null, "background"],
    ["What is your phone number (digits only)?", null, "personal"],
    ["Do you have a disability?", null, "personal"],
    ["Do you consent to your interview being recorded? (optional)", null, "consent"],
    ["Berapa gaji yang diharapkan?", null, "salary"],
    ["Why do you want to work here?", "other", "other"],
    ["Pick one", "work-auth,indonesia", "location"],
    ["Pick one", "linkedin, skills", "background"],
    ["Pick one", null, "other"],
  ])("%s", (question, tags, topic) => {
    expect(topicOf(question, tags)).toBe(topic);
  });
});

describe("groupAnswers", () => {
  it("fixed order, no empty groups, Lainnya last", () => {
    const row = (question: string) => ({ question, tags: null });
    const groups = groupAnswers([row("Favourite colour?"), row("What is your GPA?"), row("Are you willing to relocate?"), row("What is your GPA scale?")]);
    expect(groups.map((g) => [g.label, g.rows.length])).toEqual([
      ["Izin kerja dan lokasi", 1],
      ["Pendidikan dan pengalaman", 2],
      ["Lainnya", 1],
    ]);
  });
});

describe("questionName", () => {
  it("every common question has an Indonesian name; others stay as asked", () => {
    for (const { question } of STARTER_QUESTIONS) expect(questionName(question), question).not.toBe(question);
    expect(questionName("Do you own a car?")).toBe("Do you own a car?");
  });
});

describe("openQuestions", () => {
  it("knows a question by other words, but not by filler words", () => {
    expect(sameQuestion("What is your expected monthly salary?", "What is your expected monthly salary (IDR)?")).toBe(true);
    expect(sameQuestion("What is your gender? (optional)", "What is your gender?")).toBe(true);
    expect(sameQuestion("What is your English proficiency level?", "What is your highest level of education?")).toBe(false);
    expect(sameQuestion("What is your expected monthly salary?", "What is your current or last monthly salary?")).toBe(false);
  });
  it("leaves only what is not known yet", () => {
    const common = ["What is your GPA?", "Why do you want to work here?", "When can you start?", "How did you hear about this job?"].map((question) => ({ question }));
    const open = openQuestions(common, ["What is your GPA?", "When can you start?"]);
    expect(open.map((q) => q.question)).toEqual(["Why do you want to work here?", "How did you hear about this job?"]);
  });
});
