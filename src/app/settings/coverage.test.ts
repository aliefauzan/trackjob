import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { automationConfigSchema, llmConfigSchema, notifyConfigSchema, searchConfigSchema, tailoringConfigSchema } from "@/lib/config";

/** Every setting that can be saved must be somewhere on the page: a new config field fails here until it has a control. */

const source = fs
  .readdirSync(__dirname)
  .filter((f) => /\.tsx?$/.test(f) && !f.includes(".test."))
  .map((f) => fs.readFileSync(path.join(__dirname, f), "utf8"))
  .join("\n");

function leaves(value: unknown, at: string): string[] {
  if (value && typeof value === "object" && !Array.isArray(value)) return Object.entries(value).flatMap(([k, v]) => leaves(v, `${at}.${k}`));
  return [at];
}

const fields = [
  ...leaves(searchConfigSchema.parse({ postedWithinHours: 6 }), "search"),
  ...leaves(automationConfigSchema.parse({}), "automation"),
  ...leaves(llmConfigSchema.parse({}), "llm"),
  ...leaves(tailoringConfigSchema.parse({}), "tailoring"),
  ...leaves(notifyConfigSchema.parse({}), "notify"),
];

it.each(fields)("%s has a control", (field) => {
  expect(source).toMatch(new RegExp(`\\b${field.split(".").at(-1)}\\b`));
});
