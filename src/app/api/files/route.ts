import fs from "node:fs";
import path from "node:path";
import { CV_DIR } from "@/lib/db";
import { findDocumentByPdfPath } from "@/lib/repo";

/** Serves generated PDFs from data/cv only (name is relative to it, sub-folders allowed). */
export async function GET(req: Request) {
  const name = new URL(req.url).searchParams.get("name") ?? "";
  const file = path.resolve(CV_DIR, name);
  if (!file.startsWith(CV_DIR + path.sep) || !file.toLowerCase().endsWith(".pdf") || !fs.existsSync(file)) {
    return new Response("Not found", { status: 404 });
  }
  if (!(await findDocumentByPdfPath(file))) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.has("download");
  return new Response(fs.readFileSync(file), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${path.basename(file)}"`,
      "Cache-Control": "no-store",
    },
  });
}
