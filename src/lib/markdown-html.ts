/**
 * Some sources hand over Markdown that was wrapped into paragraphs as plain text
 * (web search results, Threads posts, Remote OK's bold), so the page showed "**Indonesia**",
 * "### About us" and "[link](https://…)" literally. This turns those into HTML.
 *
 * Input is the stored description HTML; the result still goes through sanitizeJobHtml before
 * it is rendered, so this only has to produce tags, not make them safe.
 */

const HAS_MARKDOWN = /\*\*[^*]+\*\*|(^|>)\s*#{1,6}\s|\]\(https?:\/\/|(^|>)\s*[-*•]\s|```/;

export function upgradeMarkdown(html: string): string {
  if (!html || !HAS_MARKDOWN.test(html)) return html;
  let s = html;
  // Code-fence lines ("```json", "```") carry no text.
  s = s.replace(/<p>\s*```[\w-]*\s*<\/p>/gi, "");
  // "# Title" / "### About us" as a whole paragraph.
  s = s.replace(/<p>\s*(#{1,6})\s+([\s\S]*?)\s*#*\s*<\/p>/g, (_, hashes: string, text: string) => (hashes.length <= 2 ? `<h3>${text}</h3>` : `<h4>${text}</h4>`));
  // Runs of "- item" / "* item" / "• item" paragraphs become one list.
  s = s.replace(/(?:<p>\s*[-*•]\s+[\s\S]*?<\/p>\s*)+/g, (run) => `<ul>${run.replace(/<p>\s*[-*•]\s+([\s\S]*?)<\/p>\s*/g, "<li>$1</li>")}</ul>`);
  // Inline: **bold**, __bold__, [text](https://…).
  s = s.replace(/\*\*([^*<>]+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s>(])__([^_<>]+?)__(?=[\s<.,;:!?)]|$)/g, "$1<strong>$2</strong>");
  s = s.replace(/\[([^\]<>]+)\]\((https?:\/\/[^)\s"<>]+)\)/g, '<a href="$2">$1</a>');
  return s;
}
