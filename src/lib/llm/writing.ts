import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { getConfig, getLlmApiKey } from "../settings";
import { runClaude, type ClaudeCall } from "./claude";
import { runOpenAiCompatibleResponses } from "./openai";

/** Routes CV parsing/writing and research through the provider selected in Settings. */
export async function runWriting<T extends z.ZodType>(call: ClaudeCall<T>): Promise<z.infer<T>> {
  const llm = await getConfig("llm");
  if (llm.writingProvider === "claude") return runClaude(call);

  const localContext = collectLocalContext(call.addDirs ?? []);
  const prompt = localContext
    ? `${call.prompt}\n\n<local_evidence_files>\n${localContext}\n</local_evidence_files>`
    : call.prompt;
  const usesWebSearch = (call.tools ?? []).some((tool) => tool === "WebSearch" || tool === "WebFetch");

  return runOpenAiCompatibleResponses({
    apiKey: await getLlmApiKey(),
    baseUrl: llm.writingApiBaseUrl,
    model: llm.writingApiModel,
    system: call.system,
    prompt,
    schema: call.schema,
    webSearch: usesWebSearch,
    timeoutMs: call.timeoutMs,
  });
}

const LOCAL_CONTEXT_LIMIT = 180_000;
const READABLE_EXTENSIONS = new Set([".json", ".md", ".txt"]);

/** OpenAI cannot use Claude's Read/Grep/Glob tools, so attach trusted portfolio text directly. */
function collectLocalContext(dirs: string[]): string {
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
