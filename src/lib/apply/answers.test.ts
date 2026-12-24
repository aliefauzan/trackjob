import { beforeEach, describe, expect, it, vi } from "vitest";
import { applicantConfigSchema } from "../config";
import { listAnswers, upsertAnswer } from "../repo";
import { getConfig, setConfig } from "../settings";
import { cvSchema, type AnswerRow } from "../types";
import { answerFor, companyNames, cvAnswer, learnAnswers, rememberUnanswered, withCvFallback } from "./answers";

vi.mock("../repo", () => ({ listAnswers: vi.fn(), upsertAnswer: vi.fn() }));
vi.mock("../settings", () => ({ getConfig: vi.fn(), setConfig: vi.fn(), getProfile: vi.fn() }));

const applicant = applicantConfigSchema.parse({ fullName: "Umar Muhdhor", email: "umar@example.com" });
const empty = applicantConfigSchema.parse({});
const row = (question: string, answer = "", tags: string | null = null, id = 1): AnswerRow => ({ id, question, answer, tags, updated_at: "" });

const cv = cvSchema.parse({
  name: "Umar Muhdhor",
  headline: "iOS Developer",
  contact: {
    email: "cv@example.com",
    phone: "+62 811 1111 1111",
    location: "Denpasar, Bali, Indonesia",
    links: [
      { label: "LinkedIn", url: "https://linkedin.com/in/umar" },
      { label: "GitHub", url: "https://github.com/umar" },
      { label: "Portfolio", url: "https://umar.dev" },
    ],
  },
  summary: "Fresh graduate building iOS apps and AI automations.",
  experience: [
    { company: "Old Co", title: "Intern", start: "Jan 2023", end: "Jun 2023" },
    { company: "Apple Developer Academy", title: "iOS Developer Learner", start: "Mar 2025", end: "Present" },
  ],
  education: [
    { school: "SMA 1 Denpasar", degree: "High School", end: "2021" },
    { school: "Universitas Udayana", degree: "Bachelor of Computer Science", field: "Informatics", end: "2026", details: ["GPA 3.71 / 4.00"] },
  ],
  skills: [{ category: "Mobile", items: ["Swift", "SwiftUI"] }, { category: "AI", items: ["Python", "Swift"] }],
  certifications: ["AWS Cloud Practitioner"],
  languages: ["Indonesian (native)", "English (professional)"],
});

describe("answerFor (ATS label variants)", () => {
  it("handles the label spellings used by Greenhouse, Lever and Workday", () => {
    expect(answerFor("Given name", applicant, [])).toBe("Umar");
    expect(answerFor("Family Name", applicant, [])).toBe("Muhdhor");
    expect(answerFor("Surname", applicant, [])).toBe("Muhdhor");
    expect(answerFor("Full legal name", applicant, [])).toBeNull();
    expect(answerFor("Legal name", applicant, [])).toBe("Umar Muhdhor");
  });
});

describe("answerFor (shared filler words)", () => {
  const bank = [
    row("What is your highest level of education?", "Bachelor's degree"),
    row("Are you legally authorized to work in Indonesia?", "Yes", null, 2),
    row("Are you legally authorized to work in this country (outside Indonesia)?", "No", null, 3),
  ];
  it("does not answer an English question with the degree", () => {
    expect(answerFor("What is your English proficiency level?", empty, bank)).toBeNull();
    expect(answerFor("What is your highest level of education", empty, bank)).toBe("Bachelor's degree");
  });
  it("keeps the two work-permit answers apart", () => {
    expect(answerFor("Are you legally authorized to work in Indonesia?", empty, bank)).toBe("Yes");
  });
});

describe("answerFor (permission to work depends on the country)", () => {
  const bank = [
    row("Are you legally authorized to work in Indonesia?", "Yes"),
    row("Do you require visa sponsorship to work in Indonesia?", "No", null, 2),
    row("Are you legally authorized to work in this country (outside Indonesia)?", "No", null, 3),
    row("Will you now or in the future require visa sponsorship to work outside Indonesia?", "Yes", null, 4),
  ];
  it("answers for the country that the question names", () => {
    expect(answerFor("Will you require sponsorship to work in Indonesia?", empty, bank)).toBe("No");
    expect(answerFor("Are you authorised to work in Indonesia", empty, bank)).toBe("Yes");
    expect(answerFor("Do you need visa sponsorship to work outside Indonesia?", empty, bank)).toBe("Yes");
  });
  it("leaves it to you when the country is missing or has no saved answer", () => {
    for (const q of ["Will you now or in the future require sponsorship?", "Will you require visa sponsorship to work in Singapore?", "Are you legally authorized to work in the country of this job?", "Let us know if you need visa sponsorship"]) expect(answerFor(q, empty, bank), q).toBeNull();
  });
  it("uses the only answer you have", () => {
    expect(answerFor("Will you require sponsorship?", empty, [row("Do you need visa sponsorship?", "No")])).toBe("No");
  });
});

describe("answerFor (a detail is named, but not asked for)", () => {
  const me = applicantConfigSchema.parse({ fullName: "Umar Muhdhor", phone: "+62 811", city: "Denpasar", expectedSalary: "12000000", linkedinUrl: "https://linkedin.com/in/umar", githubUrl: "https://github.com/umar" });
  const bank = [row("What is your expected monthly salary (IDR)?", "12000000"), row("What is your expected monthly salary (USD) for a remote role?", "2000", null, 2)];

  it("never gives the salary you ask for as the salary you earn", () => {
    for (const q of ["What is your current salary?", "Current CTC", "Current monthly salary (IDR)", "Gaji terakhir", "Last drawn salary"]) expect(answerFor(q, me, bank), q).toBeNull();
    expect(answerFor("Expected salary", me, bank)).toBe("12000000");
    expect(answerFor("Gaji yang diharapkan saat ini", me, bank)).toBe("12000000");
  });
  it("keeps rupiah and dollars apart", () => {
    expect(answerFor("Expected monthly salary (USD)", me, bank)).toBe("2000");
    expect(answerFor("Expected salary in USD", me, [])).toBeNull();
    expect(answerFor("Expected salary (IDR)", me, [])).toBe("12000000");
    expect(answerFor("Expected salary in USD", { ...me, expectedSalary: "USD 2000" }, [])).toBe("USD 2000");
  });
  it("does not answer a Yes/No question with your city or a link", () => {
    for (const q of ["Are you located in the city of Jakarta?", "Do you have experience working with GitHub Actions?", "Do you have a LinkedIn account?"]) expect(answerFor(q, me, bank), q).toBeNull();
    expect(answerFor("Are you willing to relocate?", { ...me, willingToRelocate: true }, [])).toBe("Yes");
  });
  it("uses your own answer to exactly this question first", () => {
    expect(answerFor("What is your phone number (digits only)?", me, [row("What is your phone number (digits only)?", "62811")])).toBe("62811");
    expect(answerFor("Phone number", me, [row("What is your phone number (digits only)?", "62811")])).toBe("+62 811");
  });
  it("leaves other people's numbers and where you heard about it alone", () => {
    for (const q of ["Emergency contact phone", "Phone country code", "How did you hear about this job? (LinkedIn, website)"]) expect(answerFor(q, me, bank), q).toBeNull();
  });
});

describe("withCvFallback", () => {
  it("fills empty applicant details from the CV", () => {
    const merged = withCvFallback(empty, cv);
    expect(merged).toMatchObject({
      fullName: "Umar Muhdhor",
      email: "cv@example.com",
      phone: "+62 811 1111 1111",
      city: "Denpasar",
      linkedinUrl: "https://linkedin.com/in/umar",
      githubUrl: "https://github.com/umar",
      portfolioUrl: "https://umar.dev",
    });
  });
  it("never overrides what you typed in Profile", () => {
    expect(withCvFallback(applicant, cv).email).toBe("umar@example.com");
    expect(withCvFallback(applicant, null)).toBe(applicant);
  });
});

describe("cvAnswer", () => {
  it("answers education questions from the latest degree", () => {
    expect(cvAnswer("University", cv)).toBe("Universitas Udayana");
    expect(cvAnswer("Highest level of education", cv)).toBe("Bachelor of Computer Science");
    expect(cvAnswer("Field of study / Major", cv)).toBe("Informatics");
    expect(cvAnswer("Graduation year", cv)).toBe("2026");
    expect(cvAnswer("GPA", cv)).toBe("3.71");
  });
  it("answers current-job, summary, skills and language questions", () => {
    expect(cvAnswer("Current company", cv)).toBe("Apple Developer Academy");
    expect(cvAnswer("Current job title", cv)).toBe("iOS Developer Learner");
    expect(cvAnswer("Tell us about yourself", cv)).toBe(cv.summary);
    expect(cvAnswer("Skills", cv)).toBe("Swift, SwiftUI, Python");
    expect(cvAnswer("Languages you speak", cv)).toBe("Indonesian (native), English (professional)");
    expect(cvAnswer("Certifications", cv)).toBe("AWS Cloud Practitioner");
  });
  it("leaves Yes/No and broad questions to you", () => {
    expect(cvAnswer("Do you have a bachelor's degree?", cv)).toBeNull();
    expect(cvAnswer("Are you a recent graduate?", cv)).toBeNull();
    expect(cvAnswer("Which programming languages do you use?", cv)).toBeNull();
    expect(cvAnswer("Describe your skills with Kotlin", cv)).toBeNull();
    expect(cvAnswer("University", null)).toBeNull();
  });
});

describe("answerFor with a CV", () => {
  it("uses the CV for contact fields missing from Profile", () => {
    expect(answerFor("Phone", empty, [], cv)).toBe("+62 811 1111 1111");
    expect(answerFor("First name", empty, [], cv)).toBe("Umar");
  });
  it("lets your Answer Bank beat facts inferred from the CV", () => {
    expect(answerFor("University", empty, [row("University", "Udayana University")], cv)).toBe("Udayana University");
    expect(answerFor("University", empty, [], cv)).toBe("Universitas Udayana");
  });
});

describe("rememberUnanswered", () => {
  it("adds each new question once and skips ones already in the bank", async () => {
    const added = await rememberUnanswered(
      ["Are you authorised to work in Indonesia?", "are you authorised to work in indonesia", "Email address?"],
      "extension,unanswered",
      [row("Email address")],
    );
    expect(added).toBe(1);
    expect(upsertAnswer).toHaveBeenCalledTimes(1);
    expect(upsertAnswer).toHaveBeenCalledWith({
      question: "Are you authorised to work in Indonesia?",
      answer: "",
      tags: "extension,unanswered",
    });
  });
});

describe("companyNames", () => {
  it("drops legal and generic words", () => {
    expect(companyNames("PT Gojek Indonesia")).toEqual(["gojek"]);
    expect(companyNames("Acme Inc.")).toEqual(["acme"]);
    expect(companyNames("Bank Central Asia")).toEqual(["bank central asia", "bank"]);
    expect(companyNames("PT")).toEqual([]);
  });
});

describe("learnAnswers", () => {
  beforeEach(() => {
    vi.mocked(getConfig).mockResolvedValue(applicantConfigSchema.parse({ fullName: "Umar Muhdhor", city: "Bali" }) as never);
  });

  it("saves standard fields to Profile and the rest to the Answer Bank", async () => {
    vi.mocked(listAnswers).mockResolvedValue([row("Are you authorized to work in Indonesia?", "", "extension,unanswered", 7)]);
    const result = await learnAnswers([
      { question: "Phone number", answer: "+62 812 3456 7890" },
      { question: "Expected salary (IDR)", answer: "8.000.000" },
      { question: "Are you authorized to work in Indonesia?", answer: "Yes" },
      { question: "Pronouns", answer: "he/him" },
    ]);
    expect(result.profile).toEqual(["Phone number", "Expected salary (IDR)"]);
    expect(result.bank).toEqual(["Are you authorized to work in Indonesia?", "Pronouns"]);
    expect(setConfig).toHaveBeenCalledWith("applicant", expect.objectContaining({ phone: "+62 812 3456 7890", expectedSalary: "8.000.000", city: "Bali" }));
    expect(upsertAnswer).toHaveBeenCalledWith({ id: 7, question: "Are you authorized to work in Indonesia?", answer: "Yes", tags: "extension,learned" });
    expect(upsertAnswer).toHaveBeenCalledWith({ id: undefined, question: "Pronouns", answer: "he/him", tags: "extension,learned" });
  });

  it("does not save what you earn now as the salary you ask for", async () => {
    vi.mocked(listAnswers).mockResolvedValue([]);
    vi.mocked(setConfig).mockClear();
    const result = await learnAnswers([{ question: "Current salary", answer: "9000000" }]);
    expect(result).toMatchObject({ profile: [], bank: ["Current salary"] });
    expect(setConfig).not.toHaveBeenCalled();
  });

  it("never overwrites an answer you already had", async () => {
    vi.mocked(listAnswers).mockResolvedValue([row("Pronouns", "they/them")]);
    const result = await learnAnswers([
      { question: "City", answer: "Jakarta" },
      { question: "Pronouns", answer: "he/him" },
    ]);
    expect(result.skipped).toEqual(["City", "Pronouns"]);
    expect(setConfig).not.toHaveBeenCalled();
    expect(upsertAnswer).not.toHaveBeenCalled();
  });

  it("replaces the answer this page saved a moment ago when you correct it", async () => {
    vi.mocked(listAnswers).mockResolvedValue([row("Pronouns", "he/hm", "extension,learned")]);
    const result = await learnAnswers([
      { question: "City", answer: "Denpasar", previous: "Bali" },
      { question: "Pronouns", answer: "he/him", previous: "he/hm" },
    ]);
    expect(result.profile).toEqual(["City"]);
    expect(result.bank).toEqual(["Pronouns"]);
  });

  it("skips company-specific answers and empty ones", async () => {
    vi.mocked(listAnswers).mockResolvedValue([]);
    const result = await learnAnswers(
      [
        { question: "Why do you want to join Gojek?", answer: "I use it every day." },
        { question: "What excites you about this role?", answer: "Gojek's scale." },
        { question: "Anything else?", answer: "   " },
      ],
      "PT Gojek Indonesia",
    );
    expect(result.skipped).toHaveLength(2);
    expect(upsertAnswer).not.toHaveBeenCalled();
  });
});
