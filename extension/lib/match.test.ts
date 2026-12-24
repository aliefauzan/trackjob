import fs from "node:fs";
import vm from "node:vm";
import { beforeAll, describe, expect, it } from "vitest";

interface Job {
  id: number;
  title: string;
  company: string;
  url: string;
  stage: string;
  cvPdf: string | null;
  coverLetterPdf: string | null;
}

interface Match {
  cleanLabel(s: string): string;
  humanizeName(s: string): string;
  autocompleteLabel(s: string | null): string;
  isPlaceholderOption(s: string): boolean;
  pickOption(options: string[], answer: string): number;
  fileKind(text: string, onlyFileInput: boolean): "cv" | "cover_letter" | null;
  numberText(answer: string): string;
  matchJob(jobs: Job[], url: string, title: string): Job | null;
  linkedinJobId(url: string): string | null;
}

let M: Match;
beforeAll(() => {
  // A classic script (injected into pages before content.js), so run it the way Chrome does.
  const context = vm.createContext({ URL });
  vm.runInContext(fs.readFileSync(new URL("./match.js", import.meta.url), "utf8"), context);
  M = context.TrackJobMatch as Match;
});

const job = (over: Partial<Job>): Job => ({
  id: 1,
  title: "iOS Developer",
  company: "Acme",
  url: "https://www.linkedin.com/jobs/view/4012345678",
  stage: "ready",
  cvPdf: null,
  coverLetterPdf: null,
  ...over,
});

describe("cleanLabel", () => {
  it("strips required markers and trailing colons", () => {
    expect(M.cleanLabel("First Name ✱")).toBe("First Name");
    expect(M.cleanLabel("Email*:")).toBe("Email");
    expect(M.cleanLabel("  Phone   (required) ")).toBe("Phone");
    expect(M.cleanLabel("LinkedIn Profile Required")).toBe("LinkedIn Profile");
  });
});

describe("humanizeName", () => {
  it("turns readable names into words", () => {
    expect(M.humanizeName("first_name")).toBe("first name");
    expect(M.humanizeName("linkedinUrl")).toBe("linkedin url");
  });
  it("ignores generated names", () => {
    expect(M.humanizeName("job_application[answers_attributes][0][text_value]")).toBe("");
    expect(M.humanizeName("question_12345678")).toBe("");
    expect(M.humanizeName("q_1")).toBe("");
  });
});

describe("autocompleteLabel", () => {
  it("maps the standard tokens, including section-prefixed ones", () => {
    expect(M.autocompleteLabel("given-name")).toBe("First name");
    expect(M.autocompleteLabel("section-apply email")).toBe("Email");
    expect(M.autocompleteLabel("off")).toBe("");
    expect(M.autocompleteLabel(null)).toBe("");
  });
});

describe("pickOption", () => {
  const yesNo = ["Select...", "Yes", "No"];
  it("matches exactly, ignoring case and punctuation", () => {
    expect(M.pickOption(yesNo, "yes")).toBe(1);
    expect(M.pickOption(["--", "Bachelor's Degree", "Master's Degree"], "bachelors degree")).toBe(1);
  });
  it("takes the leading Yes/No of a longer answer", () => {
    expect(M.pickOption(yesNo, "Yes, I am authorised to work in Indonesia")).toBe(1);
    expect(M.pickOption(["Ya", "Tidak"], "No")).toBe(1);
  });
  it("matches an option that starts with or contains the answer", () => {
    expect(M.pickOption(["Indonesia (+62)", "Singapore (+65)"], "Indonesia")).toBe(0);
    expect(M.pickOption(["Less than 1 year", "1-2 years", "3+ years"], "1 2 years")).toBe(1);
  });
  it("never picks the placeholder and returns -1 when nothing fits", () => {
    expect(M.pickOption(yesNo, "Select")).toBe(-1);
    expect(M.pickOption(yesNo, "Maybe later")).toBe(-1);
    expect(M.pickOption(yesNo, "")).toBe(-1);
  });
});

describe("numberText", () => {
  it("keeps a phone number and a salary whole in a field for digits", () => {
    const cases = { "+62 812-0000-1": "6281200001", "0812 0000 1234": "081200001234", "Rp 12.000.000": "12000000", "12.000.000": "12000000", "12,000,000": "12000000", "12000000": "12000000", "3.71 / 4.00": "3.71", "3,71": "3.71", "2 years": "2", "2022 - 2026": "2022", "Less than a year": "" };
    for (const [answer, want] of Object.entries(cases)) expect(M.numberText(answer), answer).toBe(want);
  });
});

describe("fileKind", () => {
  it("tells CV and cover letter uploads apart", () => {
    expect(M.fileKind("Resume/CV", false)).toBe("cv");
    expect(M.fileKind("Cover Letter attach", false)).toBe("cover_letter");
    expect(M.fileKind("Upload your CV here", false)).toBe("cv");
  });
  it("treats a lone unlabeled upload as the CV, but leaves other unknown uploads alone", () => {
    expect(M.fileKind("file", true)).toBe("cv");
    expect(M.fileKind("Portfolio attachment", false)).toBeNull();
  });
});

describe("matchJob", () => {
  const jobs = [
    job({ id: 1, company: "PT Gojek Indonesia", title: "iOS Engineer", url: "https://www.linkedin.com/jobs/view/ios-engineer-at-gojek-4011111111" }),
    job({ id: 2, company: "Acme Inc.", title: "Backend Developer", url: "https://jobs.lever.co/acme/abc-123", stage: "shortlisted" }),
    job({ id: 3, company: "Acme Inc.", title: "iOS Developer", url: "https://example.com/x", cvPdf: "/api/files?name=a.pdf" }),
    job({ id: 4, company: "AI", title: "Automation Engineer", url: "https://ai.example/jobs/1" }),
  ];

  it("matches LinkedIn postings by job id, whatever the URL shape", () => {
    expect(M.linkedinJobId("https://www.linkedin.com/jobs/search/?currentJobId=4011111111&keywords=ios")).toBe("4011111111");
    expect(M.matchJob(jobs, "https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4011111111", "")?.id).toBe(1);
  });

  it("matches the same posting URL ignoring query and trailing slash", () => {
    expect(M.matchJob(jobs, "https://jobs.lever.co/acme/abc-123/?lever-source=LinkedIn", "")?.id).toBe(2);
  });

  it("tells forms on one address apart by the job in the query, so the CV of another job is never attached", () => {
    const at = "https://job-boards.greenhouse.io/embed/job_app";
    const forms = [job({ id: 1, company: "Zeta", url: `${at}?for=zeta&token=11` }), job({ id: 2, company: "Beta", url: `${at}?for=beta&token=22` })];
    expect(M.matchJob(forms, `${at}?token=22&utm_source=x`, "")?.id).toBe(2);
    expect(M.matchJob(forms, `${at}?token=33`, "")).toBeNull();
    expect(M.matchJob(forms, at, "")).toBeNull();
    expect(M.matchJob(forms.slice(1), at, "")?.id).toBe(2);
  });

  it("falls back to the company in the ATS URL, tie-broken by job title", () => {
    expect(M.matchJob(jobs, "https://jobs.lever.co/acme/zzz-999/apply", "Acme - iOS Developer")?.id).toBe(3);
    expect(M.matchJob(jobs, "https://boards.greenhouse.io/gojek/jobs/55", "Job Application for iOS Engineer")?.id).toBe(1);
  });

  it("ignores company names too short to be meaningful and unrelated pages", () => {
    expect(M.matchJob(jobs, "https://mail.example.com/inbox", "Inbox")).toBeNull();
    expect(M.matchJob([], "https://jobs.lever.co/acme", "")).toBeNull();
  });
});
