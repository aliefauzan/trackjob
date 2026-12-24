import { describe, expect, it } from "vitest";
import { failureReason, taskFailed } from "./task-failure";

describe("failureReason", () => {
  it.each([
    ["All 72 scoring calls failed: Claude error: Failed to authenticate: OAuth session expired", /^Asisten belum login.*claude auth login/],
    ["Codex error: 401 Unauthorized", /^Asisten belum login.*codex login/],
    ["spawn claude ENOENT", /nggak ketemu/],
    ["Another hunt is running (run #6, started 10:21 from the button). Not starting.", /pencarian lain/],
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

describe("taskFailed", () => {
  it("counts a finished run where nothing worked", () => {
    expect(taskFailed({ status: "done", result: '{"scored":0,"failed":79}' })).toBe(true);
    expect(taskFailed({ status: "done", result: '{"scored":3,"failed":1}' })).toBe(false);
    expect(taskFailed({ status: "done", result: "not json" })).toBe(false);
    expect(taskFailed({ status: "failed", result: null })).toBe(true);
  });
});
