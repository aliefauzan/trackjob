import fs from "node:fs";
import path from "node:path";

const LOCAL_CONTEXT_LIMIT = 180_000;
const READABLE_EXTENSIONS = new Set([".json", ".md", ".txt"]);

/** Only Claude gets Read/Grep/Glob tools. For everything else, attach the trusted portfolio text directly. */
export function collectLocalContext(dirs: string[]): string {
  if (!dirs.length) return "";
  const blocks: string[] = [];
  let used = 0;

  const visit = (root: string, current: string, depth: number) => {
    if (depth > 4 || used >= LOCAL_CONTEXT_LIMIT) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (used >= LOCAL_CONTEXT_LIMIT) break;
      if (entry.isSymbolicLink() || entry.name.startsWith(".")) continue;
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        visit(root, fullPath, depth + 1);
        continue;
      }
      if (!entry.isFile() || !READABLE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      try {
        const text = fs.readFileSync(fullPath, "utf8");
        const room = LOCAL_CONTEXT_LIMIT - used;
        const clipped = text.slice(0, room);
        blocks.push(`<file path="${path.relative(root, fullPath)}">\n${clipped}\n</file>`);
        used += clipped.length;
      } catch {}
    }
  };

  for (const dir of dirs) visit(dir, dir, 0);
  if (used >= LOCAL_CONTEXT_LIMIT) blocks.push("[Local evidence truncated at 180,000 characters]");
  return blocks.join("\n\n");
}

/** The prompt with the readable files of `dirs` attached. */
export function withLocalContext(prompt: string, dirs: string[] = []): string {
  const context = collectLocalContext(dirs);
  return context ? `${prompt}\n\n<local_evidence_files>\n${context}\n</local_evidence_files>` : prompt;
}
