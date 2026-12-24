import fs from "node:fs";
import path from "node:path";
import { UPLOAD_DIR } from "./db";

/** Every account has its own folder: one TrackJob can serve several people. */
export function uploadDir(ownerId: string, root = UPLOAD_DIR): string {
  if (!/^[\w-]+$/.test(ownerId)) throw new Error("Not an account id.");
  return path.join(root, ownerId);
}

/** The real path of a file that this account uploaded. Throws for any other file, also behind "..", a link or an odd type. */
export function uploadedFile(value: unknown, ownerId: string, root = UPLOAD_DIR): string {
  const gone = new Error("The uploaded CV is gone. Upload it again.");
  if (typeof value !== "string") throw gone;
  let real: string;
  let own: string;
  try {
    real = fs.realpathSync(value);
    own = fs.realpathSync(uploadDir(ownerId, root));
  } catch {
    throw gone;
  }
  if (path.dirname(real) !== own) throw gone;
  return real;
}
