import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, expect, it, vi } from "vitest";
import { cvSchema } from "./types";

const m = vi.hoisted(() => ({ parseCv: vi.fn(), setProfile: vi.fn(async () => {}) }));
vi.mock("./settings", () => ({ setProfile: m.setProfile, getProfile: vi.fn(), getConfig: vi.fn(), safeJson: vi.fn() }));
vi.mock("./llm/prompts", () => ({ parseCv: m.parseCv }));

import { importCv } from "./pipeline";

const cv = cvSchema.parse({ name: "Budi Contoh", skills: [{ category: "Tools", items: ["Excel"] }] });
beforeEach(() => m.parseCv.mockResolvedValue(cv));

it("keeps the CV you have when the AI finds nothing in the new text", async () => {
  m.parseCv.mockResolvedValue(cvSchema.parse({ name: "" }));
  await expect(importCv({ rawText: "Dicari: kasir" }, () => {})).rejects.toThrow("found no CV");
  expect(m.setProfile).not.toHaveBeenCalled();
});

it("gives the AI the addresses behind the words of a PDF", async () => {
  const text = "BT /F1 12 Tf 72 720 Td (Budi Contoh LinkedIn) Tj ET";
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "import-cv-")), "cv.pdf");
  fs.writeFileSync(file, `%PDF-1.4
1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj
2 0 obj <</Type/Pages/Kids[3 0 R]/Count 1>> endobj
3 0 obj <</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>/Annots[<</Type/Annot/Subtype/Link/Rect[72 710 200 730]/A<</S/URI/URI(https://www.linkedin.com/in/example)>>>>]>> endobj
4 0 obj <</Length ${text.length}>> stream
${text}
endstream endobj
5 0 obj <</Type/Font/Subtype/Type1/BaseFont/Helvetica>> endobj
trailer <</Root 1 0 R>>
%%EOF`);
  await importCv({ pdfPath: file }, () => {});
  expect(m.parseCv).toHaveBeenCalledWith("Budi Contoh LinkedIn\n\nLinks in the file:\nhttps://www.linkedin.com/in/example");
  expect(m.setProfile).toHaveBeenCalled();
});
