import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it, vi } from "vitest";

const dir = vi.hoisted(() => ({ path: "" }));
vi.mock("./db", async () => {
  dir.path = fs.mkdtempSync(path.join(os.tmpdir(), "tj-logos-"));
  return { DATA_DIR: dir.path };
});
vi.mock("node:dns/promises", () => ({ default: { lookup: async () => { throw new Error("getaddrinfo ENOTFOUND"); } } }));
const job = (id: number, company: string) => ({ id, source: "manual", external_id: String(id), url: `https://jobs.site${id}.example/1`, company, company_logo: null, stage: "new" });
vi.mock("./repo", () => ({ logoRows: async () => [job(1, "Gone Corp"), job(2, "Next Corp")], setLogo: async () => 0 }));

import { fillLogos } from "./logo-finder";

afterAll(() => fs.rmSync(dir.path, { recursive: true, force: true }));

it("a site that does not answer gives its turn to the next company", async () => {
  const seen: string[] = [];
  const run = () => fillLogos({ limit: 1, pauseMs: 0, progress: (m) => seen.push(m.split(":")[0]) });
  await run();
  await run();
  expect(seen).toEqual(["- Gone Corp", "- Next Corp"]);
});
