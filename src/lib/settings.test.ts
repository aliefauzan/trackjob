import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ rows: new Map<string, string>() }));
vi.mock("./auth", () => ({ currentOwnerId: async () => "owner-1" }));
vi.mock("./db", () => ({
  getDb: () => async (sql: TemplateStringsArray, ...v: string[]) => {
    if (sql[0].includes("insert")) return void m.rows.set(v[1], v[2]);
    if (sql[0].includes("delete")) return void m.rows.delete(v[1]);
    return m.rows.has(v[1]) ? [{ value: m.rows.get(v[1]) }] : [];
  },
}));

import { failureReason } from "./task-failure";
import { getConfig, getLlmApiKey, hasLlmApiKey, setLlmApiKey } from "./settings";

beforeEach(() => {
  m.rows.clear();
  vi.stubEnv("TRACKJOB_AI_API_KEY", "");
  vi.stubEnv("TRACKJOB_SECRET_KEY", "a".repeat(40));
});

describe("API key", () => {
  it("is added, replaced and removed", async () => {
    expect(await hasLlmApiKey()).toBe(false);
    await setLlmApiKey(" one ");
    expect(await getLlmApiKey()).toBe("one");
    expect([...m.rows.values()].join()).not.toContain("one");
    await setLlmApiKey("two");
    expect(await getLlmApiKey()).toBe("two");
    await setLlmApiKey("");
    expect(await hasLlmApiKey()).toBe(false);
  });

  it("asks for the key again when the secret changed, and does not call that a login problem", async () => {
    await setLlmApiKey("one");
    for (const secret of ["b".repeat(40), ""]) {
      vi.stubEnv("TRACKJOB_SECRET_KEY", secret);
      expect(await hasLlmApiKey()).toBe(false);
      const error = await getLlmApiKey().catch((e: Error) => e.message);
      expect(failureReason(error as string)).toMatch(/^API key yang tersimpan nggak bisa dibuka lagi/);
    }
  });
});

it("reads a row with broken JSON as the defaults", async () => {
  m.rows.set("llm", "{oops");
  expect((await getConfig("llm")).assistant).toBe("claude");
});
