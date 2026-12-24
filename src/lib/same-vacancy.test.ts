import { describe, expect, it } from "vitest";
import { twins, type VacancyRow } from "./same-vacancy";

const row = (id: number, source: string, over: Partial<VacancyRow> = {}): VacancyRow => ({ id, source, title: "Software Developer", company: "Acme", location: "Jakarta, Indonesia", score: null, starred: 0, text_length: 900, ...over });
/** "hidden>shown" pairs. */
const pairs = (...rows: VacancyRow[]) => [...twins(rows, 60).values()].map((t) => `${t.id}>${t.shownId}`);

describe("twins", () => {
  it("shows the job board's copy instead of LinkedIn's, and either instead of a page from web search", () => {
    expect(pairs(row(1, "linkedin", { company: "PT. Acme" }), row(2, "kalibrr", { company: "PT Acme", location: "South Jakarta, DKI Jakarta" }))).toEqual(["1>2"]);
    expect(pairs(row(1, "agentreach", { location: "See posting" }), row(2, "linkedin"))).toEqual(["1>2"]);
  });

  it("never lets the better source push a match, a rated or a starred job off the list", () => {
    expect(pairs(row(1, "linkedin", { score: 62 }), row(2, "kalibrr", { score: 40 }))).toEqual(["2>1"]);
    expect(pairs(row(1, "linkedin", { score: 40 }), row(2, "kalibrr"))).toEqual(["2>1"]);
    expect(pairs(row(1, "linkedin", { starred: 1 }), row(2, "kalibrr", { score: 90 }))).toEqual(["2>1"]);
    expect(pairs(row(1, "linkedin", { starred: 1 }), row(2, "kalibrr", { starred: 1 }))).toEqual([]);
  });

  it("prefers the copy that has the ad's text", () => {
    expect(pairs(row(1, "linkedin"), row(2, "dealls", { text_length: 70 }))).toEqual(["2>1"]);
  });

  it("keeps different jobs apart: another city, another title, two ads on one board, a site or no name as the company", () => {
    expect(pairs(row(1, "linkedin"), row(2, "kalibrr", { location: "Surabaya, Jawa Timur" }))).toEqual([]);
    expect(pairs(row(1, "linkedin"), row(2, "kalibrr", { title: "Software Developer (Java)" }))).toEqual([]);
    expect(pairs(row(1, "linkedin"), row(2, "linkedin"))).toEqual([]);
    expect(pairs(row(1, "agentreach", { company: "karirhub.kemnaker.go.id" }), row(2, "web", { company: "karirhub.kemnaker.go.id" }))).toEqual([]);
    expect(pairs(row(1, "jobstreet", { company: "Pengiklan Anonim" }), row(2, "glints", { company: "Pengiklan Anonim" }))).toEqual([]);
  });
});
