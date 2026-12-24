import { describe, expect, it } from "vitest";
import { readJobFields } from "./job-fields";

const form = (o: Record<string, string>) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(o)) fd.set(k, v);
  return fd;
};

describe("readJobFields", () => {
  it("changes only the fields in the form, and clears empty ones", () => {
    expect(readJobFields(form({ salary: " Rp 12 juta ", notes: "", stage: "offer" }))).toEqual({ ok: true, patch: { salary: "Rp 12 juta", notes: null } });
  });

  it("stores dates as UTC and refuses a broken one", () => {
    expect(readJobFields(form({ interview_at: "2026-12-18T06:45:00.000Z", next_action_at: "" }))).toEqual({ ok: true, patch: { interview_at: "2026-12-18T06:45:00.000Z", next_action_at: null } });
    expect(readJobFields(form({ interview_at: "besok" })).ok).toBe(false);
  });

  it("takes me, them or automatic for the turn", () => {
    expect(readJobFields(form({ waiting_on: "me" }))).toEqual({ ok: true, patch: { waiting_on: "me" } });
    expect(readJobFields(form({ waiting_on: "" }))).toEqual({ ok: true, patch: { waiting_on: null } });
    expect(readJobFields(form({ waiting_on: "nobody" })).ok).toBe(false);
  });

  it("limits the task to 60 characters", () => {
    expect(readJobFields(form({ todo: "x".repeat(60) })).ok).toBe(true);
    expect(readJobFields(form({ todo: "x".repeat(61) }))).toEqual({ ok: false, error: "Tugas maksimal 60 huruf. Sekarang 61." });
  });

  it("only stores web links", () => {
    expect(readJobFields(form({ url: "javascript:alert(1)" })).ok).toBe(false);
    expect(readJobFields(form({ url: "" }))).toEqual({ ok: true, patch: { url: "" } });
  });
});
