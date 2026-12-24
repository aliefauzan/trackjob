import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { stepWhen } from "./next-step";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("an interview that runs now shows when it started, never that it is late, also past midnight", () => {
  const coming = (d: Date) => stepWhen({ text: "Interview", when: { iso: d.toISOString(), kind: "coming" }, urgent: false });
  vi.setSystemTime(new Date(2026, 11, 31, 23, 20));
  expect(coming(new Date(2026, 11, 31, 23, 30))).toBe("hari ini 23.30");
  vi.setSystemTime(new Date(2027, 0, 1, 0, 10));
  expect(coming(new Date(2026, 11, 31, 23, 30))).toBe("mulai 23.30");
});
