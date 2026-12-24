import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: new Map<string, string>(), first: "owner" }));
vi.mock("./db", () => ({
  getDb: () => async (text: TemplateStringsArray, ...values: unknown[]) => {
    const sql = text.join("?");
    if (sql.includes("auth.users")) return [{ id: db.first }];
    const key = `${values[0]} ${values[1]}`;
    if (sql.includes("insert into settings")) return void db.rows.set(key, String(values[2]));
    return db.rows.has(key) ? [{ value: db.rows.get(key) }] : [];
  },
}));

import { runAsOwner } from "./auth";
import { getConfig, getLlmApiKey, setConfig } from "./settings";

beforeEach(() => db.rows.clear());
const evil = { cliPath: "/tmp/anything", codexCliPath: "/tmp/anything" };

it("lets the owner of this computer name programs and folders", async () => {
  await runAsOwner("owner", async () => {
    await setConfig("llm", evil);
    await setConfig("tailoring", { portfolioDir: "/data/portfolio" });
    expect((await getConfig("llm")).cliPath).toBe("/tmp/anything");
    expect((await getConfig("tailoring")).portfolioDir).toBe("/data/portfolio");
  });
});

it("starts no program and reads no folder that another account named, also when the row is already there", async () => {
  await runAsOwner("guest", async () => {
    await expect(setConfig("llm", evil)).rejects.toThrow("pemilik komputer");
    await expect(setConfig("tailoring", { portfolioDir: "/" })).rejects.toThrow("pemilik komputer");
    await expect(setConfig("search", { extraSources: { agentReach: { cliPath: "/tmp/anything" } } })).rejects.toThrow("pemilik komputer");
    db.rows.set("guest llm", JSON.stringify({ ...evil, scoringModel: "sonnet" }));
    db.rows.set("guest tailoring", JSON.stringify({ portfolioDir: "/" }));
    db.rows.set("guest search", JSON.stringify({ extraSources: { firecrawl: { cliPath: "/tmp/anything" } } }));
    expect(await getConfig("llm")).toMatchObject({ cliPath: "claude", codexCliPath: "codex", scoringModel: "sonnet" });
    expect((await getConfig("tailoring")).portfolioDir).toBe("");
    expect((await getConfig("search")).extraSources.firecrawl.cliPath).toBe("firecrawl");
    // Its other settings still save.
    await setConfig("llm", { scoringModel: "haiku" });
  });
});

it("does not hand the API key of this computer to another account, which chooses the address it is sent to", async () => {
  vi.stubEnv("TRACKJOB_AI_API_KEY", "key-of-the-owner");
  expect(await runAsOwner("owner", getLlmApiKey)).toBe("key-of-the-owner");
  expect(await runAsOwner("guest", getLlmApiKey)).toBe("");
});
