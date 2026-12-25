import { expect, it, vi } from "vitest";
import type { Cv, JobRow } from "../types";

const m = vi.hoisted(() => ({ answer: {} as unknown }));
vi.mock("../settings", async () => {
  const { readConfig } = await vi.importActual<typeof import("../config")>("../config");
  return { getConfig: async (key: "llm") => readConfig(key, {}) };
});
vi.mock("./writing", () => ({ runWriting: async () => m.answer }));
vi.mock("./lightweight", () => ({ runLightweight: async () => m.answer }));

const { buildPrepPack, tailorCv2, tailorForJob, writeMessage } = await import("./prompts");
const { plainText } = await import("./plain-text");
const job = { title: "Engineer", company: "Acme", url: "" } as JobRow;
const cv = { name: "Budi", headline: "", summary: "", contact: {}, experience: [], projects: [], education: [], skills: [], certifications: [], languages: [], achievements: [] } as unknown as Cv;

it("takes bold marks off, and leaves other stars alone", () => {
  expect(plainText({ a: ["**Situation:** slow\n**Task:** speed **it** up"], n: 3, z: null })).toEqual({ a: ["Situation: slow\nTask: speed it up"], n: 3, z: null });
  expect(plainText("2 ** 3 ** 4, *.ts, a**b")).toBe("2 ** 3 ** 4, *.ts, a**b");
});

it("takes backticks off a command, and leaves a lone one alone", () => {
  expect(plainText("One `make test-all` gate, `pnpm test` too")).toBe("One make test-all gate, pnpm test too");
  expect(plainText("a ` b\nc ` d")).toBe("a ` b\nc ` d");
});

it("a CV, letter, message and interview pack have no asterisks in them", async () => {
  m.answer = { cv: { summary: "Uses **Go**" }, changes: [], coverLetter: "I know **Go**." };
  expect(await tailorForJob(job, cv, null)).toMatchObject({ cv: { summary: "Uses Go" }, coverLetter: "I know Go." });
  m.answer = { subject: "**Hi**", body: "**Hello**" };
  expect(await writeMessage(job, cv, "follow_up", "", null)).toEqual({ subject: "Hi", body: "Hello" });
  m.answer = { likelyQuestions: [{ suggestedAnswer: "**Action:** index" }] };
  expect(await buildPrepPack(job, cv, "interview_hr", null)).toEqual({ likelyQuestions: [{ suggestedAnswer: "Action: index" }] });
});

it("a CV2 keeps its marks, because that layout prints them in bold", async () => {
  m.answer = { cv: { sections: [{ text: "**Go**" }] }, coverLetter: "**Go**", email: { body: "**Go**" } };
  const assets = { root: "", dataDir: "", library: "", examples: {}, skills: [], extraSkills: [] } as never;
  expect(await tailorCv2(job, assets, null)).toEqual({ cv: { sections: [{ text: "**Go**" }] }, coverLetter: "Go", email: { body: "Go" } });
});
