import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ texts: [] as string[], updateDocument: vi.fn(async () => {}), htmlToPdf: vi.fn(async (_html: string, file: string) => `/pdf/${file}`) }));
vi.mock("./repo", () => ({ getDocument: async () => ({ id: 5, job_id: 1, kind: "cover_letter", content: m.texts.length > 1 ? m.texts.shift() : m.texts[0] }), getJob: async () => ({ id: 1, company: "Acme" }), latestDocument: async () => undefined, updateDocument: m.updateDocument }));
vi.mock("./settings", () => ({ getConfig: async () => ({}), getProfile: async () => ({ cv: null }), setProfile: vi.fn(), safeJson: JSON.parse }));
vi.mock("./cv/pdf", async () => ({ ...(await vi.importActual<object>("./cv/pdf")), htmlToPdf: m.htmlToPdf }));

import { renderDocument } from "./pipeline";

it("a text that was saved again while its PDF was made gets a PDF of the last text", async () => {
  m.texts = ["Versi satu", "Versi dua"];
  await renderDocument(5);
  expect(m.htmlToPdf.mock.calls.at(-1)?.[0]).toContain("Versi dua");
  expect(m.updateDocument).toHaveBeenCalledTimes(1);
});
