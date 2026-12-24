import { existsSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";
import { ATS_KINDS, REMOTE_BOARDS, sourceLabel } from "@/lib/config";
import { logoKey, SITE_LOGOS } from "./site-logo";

it("lists exactly the pictures in public/sites", () => {
  expect([...SITE_LOGOS].sort()).toEqual(readdirSync("public/sites").map((f) => f.replace(/\.png$/, "")).sort());
});

it("has a picture for every site in the settings, under the name shown there", () => {
  const names = ["LinkedIn", "Telegram", "Postingan LinkedIn, Reddit, dan n8n", "Postingan LinkedIn", "Forum n8n"];
  const sites = ["glints", "jobstreet", "kalibrr", "techinasia", "dealls", "karirhub", "mycareersfuture", "threads", "reddit", "n8n", ...REMOTE_BOARDS, ...ATS_KINDS];
  for (const name of [...names, ...sites.map(sourceLabel)]) expect(existsSync(`public/sites/${logoKey(name)}.png`), name).toBe(true);
});
