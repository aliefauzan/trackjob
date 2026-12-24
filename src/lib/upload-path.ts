import fs from "node:fs";
import path from "node:path";
import { UPLOAD_DIR } from "./db";

/** The real path of an uploaded file. Throws for any other file on this computer, also behind "..", a link or an odd type. */
export function uploadedFile(value: unknown, dir = UPLOAD_DIR): string {
  if (typeof value !== "string") throw new Error("Not an uploaded file.");
  let real: string;
  try {
    real = fs.realpathSync(value);
  } catch {
    throw new Error("The uploaded CV is gone. Upload it again.");
  }
  if (path.dirname(real) !== fs.realpathSync(dir)) throw new Error("Not an uploaded file.");
  return real;
}
