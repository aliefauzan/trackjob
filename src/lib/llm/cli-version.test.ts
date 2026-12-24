import { describe, expect, it } from "vitest";
import { olderThan } from "./cli-version";

describe("olderThan", () => {
  it("compares numbers, not text", () => {
    expect(olderThan("2.1.296 (Claude Code)", "2.1.329")).toBe(true);
    expect(olderThan("2.1.1000", "2.1.329")).toBe(false);
    expect(olderThan("2.10.0", "2.9.9")).toBe(false);
    expect(olderThan("2.1.329", "2.1.329")).toBe(false);
  });
  it("says nothing about output it cannot read", () => {
    expect(olderThan("command not found", "2.1.329")).toBe(false);
  });
});
