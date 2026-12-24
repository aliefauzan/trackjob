import { describe, expect, it } from "vitest";
import { failureCard, failureReason, taskFailed } from "./task-failure";

describe("failureReason", () => {
  it.each([
    ["All 72 scoring calls failed: Claude error: Failed to authenticate: OAuth session expired", /^Claude belum login.*`claude auth login`/],
    ["Claude error (success): Failed to authenticate", /^Claude belum login/],
    ["Failed to authenticate. API Error: 401", /^Claude belum login/],
    ["Codex error: your refresh token was revoked", /^Codex belum login.*`codex login`/],
    ["Antigravity error: authentication required", /`agy`/],
    ['Claude CLI not found ("claude"). Install…', /^Program Claude nggak ketemu/],
    ['All 3 scoring calls failed: Codex CLI not found ("codex"). Install…', /npm install -g @openai\/codex/],
    ["spawn claude ENOENT", /nggak ketemu/],
    ["job-apply-cv skill not found: /x/.claude/skills/job-apply-cv/assets/content-library.json is missing.", /^Folder portfolio/],
    ["AI API error 401: Incorrect API key provided", /^API key-nya ditolak/],
    ["Codex CLI timed out after 120s", /Kelamaan/],
    ["Another hunt is running (run #6, started 10:21 from the button). Not starting.", /pencarian lain/],
    ["Claude gave unexpected output: 401 not logged in", /^Jawaban asisten nggak kebaca/],
    ["Codex returned data that doesn't match the schema: authenticate", /^Jawaban asisten nggak kebaca/],
    ["AI API error 429: You exceeded your current quota", /^Batas API/],
    ["All 5 scoring calls failed, 60 not tried: Claude error: You've hit your limit · resets 3pm", /^Jatah asisten/],
    ["All 1 scoring calls failed: Claude error: API Error: Request rejected (429) · this may be a temporary capacity issue", /^Jatah Claude lo/],
    ["Codex error: exceeded retry limit, last status: 429 Too Many Requests", /^Jatah Codex lo/],
    ["Claude error: API Error: 529 Overloaded. This is a server-side issue, usually temporary", /^Server AI-nya lagi penuh/],
    ["Claude error (error_max_structured_output_retries): ", /^Jawaban asisten nggak kebaca/],
    ["Claude error: There's an issue with the selected model (opuss). It may not exist or you may not have access to it.", /^Nama modelnya nggak dikenal/],
    ["AI API error 404: The model `gpt-9` does not exist", /^Nama modelnya nggak dikenal/],
    ["Kalibrr HTTP 503", /^Kalibrr HTTP 503/],
    ["CV text is empty.", /hasil scan/],
    ["The AI found no CV in that text.", /CV lo yang sekarang nggak diubah/],
    ["No password given", /kata sandi/],
    ["Invalid PDF structure.", /bukan PDF/],
    ["Job 5918 not found", /sudah dihapus/],
    ["LinkedIn HTTP 429", /membatasi/],
    [null, /nggak kecatat/],
    ["", /nggak kecatat/],
  ])("explains %j", (error, text) => expect(failureReason(error)).toMatch(text));

  it("keeps an error it does not know, cut short", () => {
    expect(failureReason("weird thing")).toBe("weird thing");
    expect(failureReason("x".repeat(999))).toHaveLength(300);
  });
  it("does not read a job id or count as an HTTP status", () => {
    expect(failureReason("Document 4012 has no text")).toBe("Document 4012 has no text");
  });
});

describe("failureCard", () => {
  it("says a login failure in plain words and links to the assistant settings", () => {
    const card = failureCard("Claude error: Failed to authenticate: OAuth session expired and could not be refreshed — run `claude auth login`");
    expect(card.text).toBe("Claude belum login. Jalanin `claude auth login` di terminal, lalu coba lagi.");
    expect(card.fix).toEqual({ href: "/settings?tab=ai", label: "Buka Pengaturan, Asisten AI" });
    expect(failureCard("AI API error 401: Incorrect API key provided").fix).not.toBeNull();
  });
  it("has no link when the assistant is not the problem", () => {
    expect(failureCard("Job 5918 not found")).toEqual({ text: "Lokernya sudah dihapus.", fix: null });
    expect(failureCard("LinkedIn HTTP 429").fix).toBeNull();
  });
});

describe("taskFailed", () => {
  it("counts a finished run where nothing worked", () => {
    expect(taskFailed({ status: "done", result: '{"scored":0,"failed":79}' })).toBe(true);
    expect(taskFailed({ status: "done", result: '{"scored":3,"failed":1}' })).toBe(false);
    expect(taskFailed({ status: "done", result: "not json" })).toBe(false);
    expect(taskFailed({ status: "failed", result: null })).toBe(true);
  });
});
