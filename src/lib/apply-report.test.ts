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
  it.each(["Password", "Create a passcode", "Kata sandi baru", "OTP", "Enter the verification code", "Kode verifikasi dari email", "PIN", "Enter PIN", "Sandi", "2FA code", "One-time code", "Authentication code"])("refuses %s without repeating it", (question) => {
    expect(() => readAnswers([{ question, answer: "s3cret-value" }])).toThrow(/Refused/);
    try { readAnswers([{ question, answer: "s3cret-value" }]); } catch (e) { expect((e as Error).message).not.toContain("s3cret-value"); }
  });
  it.each(["password: hunter2", "Kata sandi = abc123", "Kode OTP 482913", "OTP: 4829"])("refuses the value itself: %s", (value) => {
    expect(() => readAnswers([{ question: "Login", answer: value }])).toThrow(/Refused/);
    expect(() => readBlanks([{ question: "Login", reason: value }])).toThrow(/Refused/);
    expect(() => readReport({ assistant: "claude", status: "needs_you", needs: value }, undefined, none)).toThrow(/Refused/);
    try { readBlanks([{ question: "Login", reason: value }]); } catch (e) { expect((e as Error).message).not.toContain(value); }
  });
  it.each([["OTP", "482913"], ["OTP", "Kodenya 482 913"], ["Password", "hunter2!"]])("refuses the value in the reason of a blank: %s", (question, reason) => {
    expect(() => readBlanks([{ question, reason }])).toThrow(/Refused/);
    try { readBlanks([{ question, reason }]); } catch (e) { expect((e as Error).message).not.toContain(reason); }
  });
  it.each(["Lo ketik sendiri", "Rahasia", "Minta kode 6 digit dari email lo"])("keeps an ordinary reason for a secret field: %s", (reason) => {
    expect(readBlanks([{ question: "Password", reason }])).toHaveLength(1);
  });
  it("text about passwords and codes is fine", () => {
    for (const answer of ["Built an OTP login for 100 users", "Reset password flow: 3 screens", "Kode pos 80361", "PIN code 560001"]) expect(readAnswers([{ question: "Pengalaman", answer }])).toHaveLength(1);
    expect(readAnswers([{ question: "PIN code", answer: "560001" }, { question: "Pinned repositories", answer: "x" }])).toHaveLength(2);
    expect(readReport({ assistant: "claude", status: "needs_you", needs: "Ketik kode verifikasi 6 digit dari email lo. Kata sandi: lo isi sendiri" }, undefined, none).status).toBe("needs_you");
  });
  it("drops what Postgres cannot store", () => {
    expect(readAnswers([{ question: "a\0b", answer: "x \ud83d" }])).toEqual([{ question: "ab", answer: "x \ufffd" }]);
  });
  it("lets ordinary questions through, and a password as a blank", () => {
    expect(readAnswers([{ question: "Describe your cloud footprint", answer: "GCP" }])).toHaveLength(1);
    expect(readBlanks([{ question: "Password", reason: "Lo ketik sendiri" }])).toHaveLength(1);
    expect(() => readAnswers({ question: "x" })).toThrow("JSON list");
  });
});
