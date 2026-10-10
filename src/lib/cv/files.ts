import path from "node:path";
import { CV_DIR } from "../db";

/** Dashboard URL for a generated file under data/cv. */
export function fileHref(file: string | null | undefined, download = false): string | null {
  if (!file) return null;
  return `/api/files?name=${encodeURIComponent(path.relative(CV_DIR, file))}${download ? "&download" : ""}`;
}
