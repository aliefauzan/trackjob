import { describe, expect, it } from "vitest";
import { readAnswers, readBlanks, readReport } from "./apply-report";

const none = () => { throw new Error("no file"); };

describe("readReport", () => {
  it("needs an assistant only to start", () => {
    expect(() => readReport({}, undefined, none)).toThrow("--assistant is required");
    expect(readReport({ step: "form" }, { assistant: "codex" }, none)).toMatchObject({ assistant: "codex", step: "form", status: undefined });
    expect(() => readReport({ assistant: "gpt" }, undefined, none)).toThrow("must be one of");
  });
  it("refuses sent: only the user sends", () => {
    expect(() => readReport({ assistant: "claude", status: "sent" }, undefined, none)).toThrow("tj stage <id> applied");
  });
  it("needs_you says what, and ready is the last step", () => {
    expect(() => readReport({ assistant: "claude", status: "needs_you" }, undefined, none)).toThrow("--needs");
    expect(() => readReport({ assistant: "claude", needs: "Login" }, undefined, none)).toThrow("needs_you");
    expect(readReport({ assistant: "claude", status: "ready" }, undefined, none).step).toBe("send");
  });
  it("accepts only web addresses and reads the files", () => {
    expect(() => readReport({ assistant: "claude", "form-url": "javascript:alert(1)" }, undefined, none)).toThrow("http");
    const r = readReport({ assistant: "claude", answers: "a.json", blanks: "b.json" }, undefined, (f) => (f === "a.json" ? [{ question: "Tahun Go", answer: 0 }] : [{ question: "Esai", reason: "Form melarang AI" }]));
    expect(r).toMatchObject({ answers: [{ question: "Tahun Go", answer: "0" }], blanks: [{ question: "Esai", reason: "Form melarang AI" }] });
  });
});

describe("secrets", () => {
  it.each(["Password", "Create a passcode", "Kata sandi baru", "OTP", "Enter the verification code", "Kode verifikasi dari email"])("refuses %s without repeating it", (question) => {
    expect(() => readAnswers([{ question, answer: "s3cret-value" }])).toThrow(/Refused/);
    try { readAnswers([{ question, answer: "s3cret-value" }]); } catch (e) { expect((e as Error).message).not.toContain("s3cret-value"); }
  });
  it("lets ordinary questions through, and a password as a blank", () => {
    expect(readAnswers([{ question: "Describe your cloud footprint", answer: "GCP" }])).toHaveLength(1);
    expect(readBlanks([{ question: "Password", reason: "Lo ketik sendiri" }])).toHaveLength(1);
    expect(() => readAnswers({ question: "x" })).toThrow("JSON list");
  });
});
