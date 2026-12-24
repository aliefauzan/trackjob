import { describe, expect, it } from "vitest";
import { readChecklistDone, readMatch, readPrepPack } from "./stored-json";

describe("readMatch", () => {
  it("fills in what an older rating does not have", () => {
    expect(readMatch(JSON.stringify({ score: 72, summary: "Cocok" }))).toMatchObject({ summary: "Cocok", matchedSkills: [], missingSkills: [], redFlags: [], seniorityFit: "unknown", language: "en" });
  });
  it("drops fields of the wrong type instead of failing", () => {
    expect(readMatch(JSON.stringify({ summary: null, matchedSkills: ["Go", 1, null], missingSkills: "Rust", redFlags: { a: 1 }, seniorityFit: "x" }))).toMatchObject({ summary: "", matchedSkills: ["Go"], missingSkills: [], redFlags: [], seniorityFit: "unknown" });
  });
  it("is null when there is nothing to show", () => {
    for (const raw of [null, "", "{broken", "null", '"ok"', "[]", "{}", '{"score":72}']) expect(readMatch(raw)).toBeNull();
  });
});

describe("readPrepPack", () => {
  it("keeps the parts that are there", () => {
    const p = readPrepPack(JSON.stringify({ pitch: "Halo", company: { overview: "x", recentNews: [null, { title: "t" }] }, likelyQuestions: [{ question: "q", category: "new" }] }))!;
    expect(p.pitch).toBe("Halo");
    expect(p.company).toMatchObject({ overview: "x", products: [], sources: [], recentNews: [{ title: "t", url: "", date: "", why: "" }] });
    expect(p.role).toMatchObject({ whatTheyNeed: "", gapsAndHowToAddress: [] });
    expect(p.likelyQuestions[0]).toMatchObject({ category: "role", suggestedAnswer: "" });
  });
  it("is null for a broken or empty pack", () => {
    for (const raw of ["{broken", "null", "[]", "{}", '{"company":null}']) expect(readPrepPack(raw)).toBeNull();
  });
});

it("readChecklistDone ignores lines that are gone and lines ticked twice", () => {
  expect(readChecklistDone("[0,1,1,7,-1,\"0\"]", 2)).toEqual([0, 1]);
  expect(readChecklistDone("{broken", 2)).toEqual([]);
  expect(readChecklistDone("null", 2)).toEqual([]);
});
