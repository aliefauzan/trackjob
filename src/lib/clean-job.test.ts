import { expect, it, vi } from "vitest";

const saved = vi.hoisted(() => ({ values: [] as unknown[] }));
vi.mock("./db", () => ({ getDb: () => async (_: TemplateStringsArray, ...values: unknown[]) => { saved.values.push(...values); return [{ id: 1 }]; } }));

import { runAsOwner } from "./auth";
import { insertJob } from "./repo";

it("stores no terminal codes and no link that is not a web address", async () => {
  const job = { source: "web", external_id: "1", title: "Engineer\u001b]52;c;cm0gLXJm\u0007\u001b[2J", company: "Acme\u0000", description_text: "Line 1\n\tLine 2" };
  await runAsOwner("me", () => insertJob({ ...job, url: "javascript:alert(1)" }));
  expect(saved.values).toContain("Engineer]52;c;cm0gLXJm[2J");
  expect(saved.values).toContain("Acme");
  expect(saved.values).toContain("Line 1\n\tLine 2");
  expect(saved.values).not.toContain("javascript:alert(1)");
  await runAsOwner("me", () => insertJob({ ...job, url: "https://example.com/1" }));
  expect(saved.values).toContain("https://example.com/1");
});
