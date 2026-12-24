import { describe, expect, it } from "vitest";
import { errorText, readFlags, wholeNumber } from "./cli-flags";

const known = { values: ["--days"], switches: ["--dry"] };

describe("readFlags", () => {
  it("reads values and switches, also after pnpm's own --", () => {
    expect(readFlags(["--", "--days", "14", "--dry"], known)).toEqual({ "--days": "14", "--dry": "true" });
  });
  it("refuses a misspelled flag and a missing value", () => {
    expect(() => readFlags(["--dry-run"], known)).toThrow("Unknown flag: --dry-run. Flags: --days, --dry");
    expect(() => readFlags(["--days", "--dry"], known)).toThrow("--days needs a value");
  });
  it("refuses a number that is none", () => {
    expect(wholeNumber({}, "--days", 30)).toBe(30);
    expect(wholeNumber({ "--days": "7" }, "--days", 30)).toBe(7);
    expect(() => wholeNumber({ "--days": "two" }, "--days", 30)).toThrow("--days must be a whole number, 1 or more");
    expect(() => wholeNumber({ "--days": "0" }, "--days", 30)).toThrow("1 or more");
  });
});

describe("errorText", () => {
  it("says what to do when the database is off, and leaves other errors as they are", () => {
    expect(errorText(Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:54322"), { code: "ECONNREFUSED" }))).toContain("pnpm launch");
    // Node gives this one no message at all when "localhost" has two addresses.
    expect(errorText(Object.assign(new AggregateError([]), { code: "ECONNREFUSED" }))).toContain("pnpm launch");
    expect(errorText(new Error("No job #7"))).toBe("No job #7");
  });
});
