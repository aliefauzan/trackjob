import { describe, expect, it } from "vitest";

import { DEFAULT_HUNT_OPTIONS } from "@/lib/hunt/run";
import { DEFAULT_RUN_OPTIONS } from "./hunt-header";

describe("DEFAULT_RUN_OPTIONS", () => {
  it("a button hunt uses the same defaults as pnpm hunt", () => {
    expect(DEFAULT_RUN_OPTIONS.within).toBe("week");
    expect(DEFAULT_RUN_OPTIONS).toEqual({
      within: DEFAULT_HUNT_OPTIONS.within,
      score: DEFAULT_HUNT_OPTIONS.score,
      refilter: DEFAULT_HUNT_OPTIONS.refilter,
      top: DEFAULT_HUNT_OPTIONS.top,
    });
  });
});
