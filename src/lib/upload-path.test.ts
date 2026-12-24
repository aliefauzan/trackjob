import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { uploadedFile } from "./upload-path";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "tj-upload-"));
const dir = path.join(root, "uploads");
fs.mkdirSync(dir);
fs.writeFileSync(path.join(dir, "cv.pdf"), "x");
fs.writeFileSync(path.join(root, "secret.txt"), "x");
fs.mkdirSync(path.join(root, "uploads-other"));
fs.writeFileSync(path.join(root, "uploads-other", "cv.pdf"), "x");
fs.symlinkSync(path.join(root, "secret.txt"), path.join(dir, "link.pdf"));
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

it("accepts an uploaded file only", () => {
  expect(uploadedFile(path.join(dir, "cv.pdf"), dir)).toBe(fs.realpathSync(path.join(dir, "cv.pdf")));
  for (const bad of [path.join(root, "secret.txt"), `${dir}/../secret.txt`, path.join(dir, "link.pdf"), path.join(root, "uploads-other", "cv.pdf"), path.join(dir, "gone.pdf"), dir, [path.join(dir, "cv.pdf")], { toString: () => path.join(dir, "cv.pdf") }, null, undefined, 1])
    expect(() => uploadedFile(bad, dir), String(bad)).toThrow();
});
