import { describe, expect, it, vi } from "vitest";
import { cvFileName } from "./pdf";

vi.mock("playwright", () => ({ chromium: {} }));

describe("cvFileName", () => {
  it("builds a recruiter-friendly file name", () => {
    expect(cvFileName("Jane Doe", "Acme Corp", 42)).toBe("Jane_Doe_CV_Acme_Corp_42.pdf");
    expect(cvFileName("Jane Doe", "Acme Corp", 42, "Cover_Letter")).toBe("Jane_Doe_Cover_Letter_Acme_Corp_42.pdf");
  });

  it("replaces punctuation but keeps letters from any alphabet", () => {
    expect(cvFileName("Ümar Müh-dhor", "PT. Prima Vista (Solusi)", 7)).toBe("Ümar_Müh_dhor_CV_PT_Prima_Vista_Solusi_7.pdf");
  });

  it("falls back when name or company is empty", () => {
    expect(cvFileName("", "", 1)).toBe("Candidate_CV_Company_1.pdf");
  });

  it("caps very long parts", () => {
    const long = "A".repeat(100);
    expect(cvFileName(long, long, 3)).toBe(`${"A".repeat(40)}_CV_${"A".repeat(40)}_3.pdf`);
  });
});
