import { describe, expect, it } from "vitest";
import { replyTitle, siteOutcomes, weeklySent } from "./analytics";

describe("replyTitle", () => {
  it.each([
    [128, 34, "1 dari 4 lamaran lo dibalas"],
    [100, 50, "1 dari 2 lamaran lo dibalas"],
    [1200, 1, "1 dari 1.200 lamaran lo dibalas"],
    [0, 0, "Belum ada lamaran terkirim"],
    [1, 0, "Lamaran pertama lo belum dibalas"],
    [12, 0, "Belum ada balasan dari 12 lamaran"],
    [1, 1, "Lamaran pertama lo dibalas"],
    [3, 3, "Semua 3 lamaran lo dibalas"],
    [3, 1, "1 dari 3 lamaran lo dibalas"],
    [9, 2, "2 dari 9 lamaran lo dibalas"],
    [20, 15, "15 dari 20 lamaran lo dibalas"],
  ])("%i sent, %i replied", (sent, replied, title) => {
    expect(replyTitle(sent, replied)).toBe(title);
  });
});

describe("weeklySent", () => {
  const now = new Date(2026, 11, 24, 15); // Thursday
  const at = (m: number, d: number) => new Date(2026, m - 1, d, 11).toISOString();

  it("counts from Monday to Sunday, keeps empty weeks, ends with this week", () => {
    expect(weeklySent([at(12, 1), at(12, 14), at(12, 20), at(12, 21)], now)).toEqual([
      { start: "2026-11-30", count: 1 },
      { start: "2026-12-07", count: 0 },
      { start: "2026-12-14", count: 2 },
      { start: "2026-12-21", count: 1 },
    ]);
  });
  it("shows the last six weeks at most", () => {
    const weeks = weeklySent([at(1, 5), at(12, 22)], now);
    expect(weeks).toHaveLength(6);
    expect(weeks[0].start).toBe("2026-11-16");
    expect(weeks.at(-1)).toEqual({ start: "2026-12-21", count: 1 });
  });
  it("is this week alone without applications", () => {
    expect(weeklySent([], now)).toEqual([{ start: "2026-12-21", count: 0 }]);
  });
});

describe("siteOutcomes", () => {
  it("joins sources with one name, drops small ones, computes the chance", () => {
    expect(
      siteOutcomes([
        { source: "linkedin", sent: 49, rejected: 7, advanced: 3 },
        { source: "web", sent: 18, rejected: 2, advanced: 2 },
        { source: "agentreach", sent: 2, rejected: 0, advanced: 0 },
        { source: "manual", sent: 5, rejected: 1, advanced: 1 },
        { source: "ashby", sent: 4, rejected: 0, advanced: 4 },
      ]),
    ).toEqual([
      { name: "LinkedIn", sent: 49, rejected: 7, advanced: 3, chance: 3 / 49 },
      { name: "Pencarian web", sent: 20, rejected: 2, advanced: 2, chance: 0.1 },
      { name: "Tambah sendiri", sent: 5, rejected: 1, advanced: 1, chance: 0.2 },
    ]);
  });
});
