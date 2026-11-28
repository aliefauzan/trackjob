import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-next";

describe("safeNext", () => {
  it("keeps same-origin paths with query and hash", () => {
    expect(safeNext("/jobs/12?tab=cv#notes")).toBe("/jobs/12?tab=cv#notes");
    expect(safeNext("/")).toBe("/");
  });

  it.each(["//evil.com", "/\\evil.com", "/\\/evil.com", "https://evil.com", "evil.com", "", "/%5C%5Cevil.com/x", "/.//evil.com", "/a/..//evil.com", "/./\\evil.com"])("rejects or neutralises %s", (v) => {
    const out = safeNext(v);
    expect(out.startsWith("/")).toBe(true);
    expect(out.startsWith("//")).toBe(false);
    expect(new URL(out, "http://app.test").origin).toBe("http://app.test");
  });

  it("falls back to / for non-strings", () => {
    expect(safeNext(undefined)).toBe("/");
    expect(safeNext(["/a"])).toBe("/");
    expect(safeNext(null)).toBe("/");
  });
});
