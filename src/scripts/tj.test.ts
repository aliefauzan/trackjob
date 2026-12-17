import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/db", () => ({ getDb: vi.fn(), closeDb: vi.fn(), DATA_DIR: "/tmp", BROWSER_PROFILE_DIR: "/tmp" }));

const { addWorkingDays, cvUrl, localIso, parseArgs, parseContact } = await import("./tj");

describe("tj helpers", () => {
  it("splits positionals, value flags and boolean flags", () => {
    expect(parseArgs(["12", "13", "applied", "--cv", "t.abc", "--json", "--next", "5"])).toEqual({ pos: ["12", "13", "applied"], opt: { cv: "t.abc", json: "true", next: "5" } });
    expect(() => parseArgs(["--note"])).toThrow("--note needs a value");
  });
  it("counts working days and lands at 09:00", () => {
    // Thursday 17 Dec 2026 + 7 working days = Monday 28 Dec 2026.
    const d = addWorkingDays(new Date(2026, 11, 17, 20, 0), 7);
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 28, 9]);
    // Friday + 1 = Monday.
    expect(addWorkingDays(new Date(2026, 11, 18), 1).getDate()).toBe(21);
  });
  it("turns a tab id into a link and keeps a URL", () => {
    expect(cvUrl("t.abc", "https://docs.google.com/document/d/X")).toBe("https://docs.google.com/document/d/X/edit?tab=t.abc");
    expect(cvUrl("abc", "https://docs.google.com/document/d/X")).toBe("https://docs.google.com/document/d/X/edit?tab=t.abc");
    expect(cvUrl("https://a/b", "")).toBe("https://a/b");
    expect(() => cvUrl("t.abc", "")).toThrow("CV_DOC_URL");
  });
  it("reads local dates", () => {
    expect(new Date(localIso("2026-12-18 14:45")).getHours()).toBe(14);
    expect(() => localIso("soon")).toThrow("Not a date");
  });
  it("reads a contact", () => {
    expect(parseContact("Rina HR <rina@acme.co>")).toEqual({ name: "Rina HR", email: "rina@acme.co" });
    expect(parseContact("rina@acme.co")).toEqual({ name: "", email: "rina@acme.co" });
    expect(parseContact("Rina HR")).toEqual({ name: "Rina HR", email: null });
  });
});
