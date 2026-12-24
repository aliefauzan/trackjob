import { expect, it, vi } from "vitest";

const saved = vi.hoisted(() => ({ values: [] as unknown[] }));
vi.mock("./db", () => ({ getDb: () => async (_: TemplateStringsArray, ...values: unknown[]) => { saved.values.push(...values); return [{ id: 1 }]; } }));

import { runAsOwner } from "./auth";
import { insertJob, withoutControls } from "./repo";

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

it("takes out every control character, and line ends only where a field is one line", () => {
  const all = Array.from({ length: 0xa0 }, (_, i) => String.fromCharCode(i)).filter((c) => c < " " || c > "~").join("");
  const bad = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/;
  const out = withoutControls({ title: `A\r\nB\tC${all}`, company: "PT\nAcme", location: "Kota\tSatu", salary: "1\n2", description_text: `One\r\nTwo\rThree\n\tFour${all}`, notes: "x\r\ny", score: 7, posted_at: null });
  expect(out).toMatchObject({ company: "PT Acme", location: "Kota Satu", salary: "1 2", notes: "x\ny", score: 7, posted_at: null });
  expect(out.title).toMatch(/^A B C *$/);
  expect(out.description_text).toMatch(/^One\nTwoThree\n\tFour/);
  for (const v of [out.title, out.description_text]) expect(v).not.toMatch(bad);
  expect(withoutControls({ title: "Señor – São Paulo 🚀" }).title).toBe("Señor – São Paulo 🚀");
});
