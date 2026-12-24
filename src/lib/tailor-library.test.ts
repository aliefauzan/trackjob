import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ doc: { id: 1, job_id: 1, kind: "cv", content: "", changes_json: "" } as Record<string, unknown>, revise: vi.fn() }));
vi.mock("./repo", () => ({
  getJob: async () => ({ id: 1, company: "Acme", stage: "applied" }), getMatch: () => ({ score: 90 }), addEvent: vi.fn(), setStage: vi.fn(),
  addDocument: async (d: Record<string, unknown>) => (d.kind === "cv" ? (Object.assign(m.doc, d), 1) : 2),
  getDocument: async (id: number) => (id === 1 ? { ...m.doc } : { id, job_id: 1, kind: "cover_letter", content: "Halo" }),
  latestDocument: async () => undefined,
  updateDocument: async (id: number, patch: object) => void (id === 1 && Object.assign(m.doc, patch)),
}));
vi.mock("./settings", () => ({ getConfig: async () => ({ maxRevisions: 3 }), getProfile: async () => ({ cv: null }), setProfile: vi.fn(), safeJson: JSON.parse }));
vi.mock("./cv/pdf", async () => ({ ...(await vi.importActual<object>("./cv/pdf")), htmlToPdf: async (_html: string, file: string) => file, pdfPageCount: () => 1 }));
vi.mock("./cv/portfolio", () => ({ loadPortfolio: async () => ({}), declaredSkills: vi.fn(), portfolioEvidence: vi.fn() }));
const cv = (text: string) => ({ meta: { lang: "en", fileName: "CV" }, header: { name: "Budi", contacts: [] }, sections: [{ title: "Summary", type: "text", text }] });
vi.mock("./llm/prompts", () => ({
  reviseCv2: m.revise,
  tailorCv2: async () => ({
    base: "general", cv: cv("Dari AI"), changes: [], coverLetter: "Halo", email: null,
    requirements: { role: "", company: "", constraints: {}, requirements: [{ id: "R1", priority: "must", text: "Go", keywords: ["Go"], status: "covered", evidence: "" }] },
  }),
}));

import { tailor } from "./pipeline";

it("a CV that the user saved while the AI was fixing it keeps the text of the user", async () => {
  m.revise.mockImplementation(async () => {
    m.doc.content = JSON.stringify(cv("Tulisan gw"));
    return { cv: cv("Go, dari AI"), changes: ["Go ditambah"] };
  });
  await tailor(1, () => {});
  expect(m.doc.content).toContain("Tulisan gw");
  expect(m.revise).toHaveBeenCalledTimes(1);
});
