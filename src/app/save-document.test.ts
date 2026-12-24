import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ kind: "cover_letter", updateDocument: vi.fn(async () => {}), enqueueTask: vi.fn(async () => 1) }));
vi.mock("@/lib/repo", () => ({ getDocument: async () => ({ id: 5, kind: m.kind }), updateDocument: m.updateDocument, enqueueTask: m.enqueueTask }));
vi.mock("@/lib/settings", () => ({ getConfig: vi.fn(), setConfig: vi.fn(), getProfile: vi.fn(), setProfile: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { saveDocument } from "./actions";

it("takes the PDF of the old text away until the new one is made", async () => {
  await saveDocument(5, "Surat baru");
  expect(m.updateDocument).toHaveBeenCalledWith(5, { content: "Surat baru", pdf_path: null });
  expect(m.enqueueTask).toHaveBeenCalledWith("render_cv", { docId: 5 });
});
