import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, expect, it } from "vitest";
import { uploadDir, uploadedFile } from "./upload-path";

const top = fs.mkdtempSync(path.join(os.tmpdir(), "tj-upload-"));
const root = path.join(top, "uploads");
const mine = path.join(root, "me");
const other = path.join(root, "other");
for (const dir of [mine, other]) fs.mkdirSync(dir, { recursive: true });
for (const file of [path.join(mine, "cv.pdf"), path.join(other, "cv.pdf"), path.join(root, "old.pdf"), path.join(top, "secret.txt")]) fs.writeFileSync(file, "x");
fs.symlinkSync(path.join(top, "secret.txt"), path.join(mine, "link.pdf"));
afterAll(() => fs.rmSync(top, { recursive: true, force: true }));

it("accepts a file that this account uploaded, and nothing else", () => {
  const cv = path.join(mine, "cv.pdf");
  expect(uploadedFile(cv, "me", root)).toBe(fs.realpathSync(cv));
  for (const bad of [path.join(other, "cv.pdf"), `${mine}/../other/cv.pdf`, path.join(root, "old.pdf"), path.join(top, "secret.txt"), path.join(mine, "link.pdf"), path.join(mine, "gone.pdf"), mine, [cv], { toString: () => cv }, null, undefined, 1])
    expect(() => uploadedFile(bad, "me", root), String(bad)).toThrow("gone");
});

it("never leaves the upload folder through an account id", () => {
  for (const id of ["..", "", "a/b", "../me"]) expect(() => uploadDir(id, root)).toThrow();
});
