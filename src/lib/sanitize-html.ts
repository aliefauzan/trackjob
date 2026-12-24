/**
 * Job descriptions come from third-party sites (job boards, forums, LinkedIn) and the job page
 * renders them as HTML. Everything goes through this whitelist first: a short list of formatting
 * tags, no attributes except an http(s) link target, all text escaped, scripts and the like dropped
 * with their contents.
 */
import { load } from "cheerio";

/** The parts of a parsed node (domhandler, under cheerio) read here. */
type Node = { type: string; data?: string; name?: string; attribs?: Record<string, string>; children?: Node[] };

/** Allowed tags, mapped to what is kept (headings shrink to the page's h3/h4). */
const TAGS: Record<string, string> = {
  p: "p", br: "br", ul: "ul", ol: "ol", li: "li",
  strong: "strong", b: "strong", em: "em", i: "em", u: "u",
  h1: "h3", h2: "h3", h3: "h3", h4: "h4", h5: "h4", h6: "h4",
  blockquote: "blockquote", pre: "pre", code: "code", a: "a",
};
/** Dropped with everything inside them. */
const DROP = new Set(["script", "style", "iframe", "object", "embed", "noscript", "template", "svg", "math", "form", "input", "button", "select", "textarea", "head", "title", "meta", "link", "base", "frame", "frameset"]);
/** Block wrappers that become a paragraph when they hold only inline content. */
const WRAPPERS = new Set(["div", "section", "article", "main", "header", "footer", "aside"]);
const BLOCK = new Set(["p", "ul", "ol", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre", "table", ...WRAPPERS]);

/** The marker full-ads.ts puts in front of a full ad; kept so the ad is not fetched again. */
const FULL_AD_MARK = /^<!-- [a-z]+:full -->/;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function safeHref(href: string | undefined): string | null {
  if (!href) return null;
  try {
    const url = new URL(href.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Tags nested deeper than this are unwrapped by code that does not call itself: broken HTML can nest 30,000 deep. */
const MAX_DEPTH = 100;

/** Only the text of a branch, without recursion. */
function plain(nodes: Node[]): string {
  let out = "";
  const stack = [...nodes].reverse();
  for (let n = stack.pop(); n; n = stack.pop()) {
    if (n.type === "text") out += esc(n.data ?? "");
    else if (n.type === "tag" && !DROP.has((n.name ?? "").toLowerCase())) for (const c of [...(n.children ?? [])].reverse()) stack.push(c);
  }
  return out;
}

function render(nodes: Node[], depth = 0): string {
  if (depth > MAX_DEPTH) return plain(nodes);
  let out = "";
  for (const n of nodes) {
    if (n.type === "text") {
      out += esc(n.data ?? "");
      continue;
    }
    if (n.type !== "tag" && n.type !== "script" && n.type !== "style") continue; // comments, directives, CDATA
    const name = (n.name ?? "").toLowerCase();
    if (DROP.has(name)) continue;
    const children = n.children ?? [];
    const inner = render(children, depth + 1);
    const tag = TAGS[name];
    if (tag === "br") out += "<br>";
    else if (tag === "a") {
      const href = safeHref(n.attribs?.href);
      out += href && inner.trim() ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer nofollow">${inner}</a>` : inner;
    } else if (tag) out += inner.trim() ? `<${tag}>${inner}</${tag}>` : "";
    else if (WRAPPERS.has(name)) {
      const hasBlock = children.some((c) => c.type === "tag" && BLOCK.has((c.name ?? "").toLowerCase()));
      out += hasBlock || !inner.trim() ? inner : `<p>${inner}</p>`;
    } else if (name === "tr" || name === "td" || name === "th") out += `${inner} `;
    else out += inner; // span, font, table, img … unwrapped (img has no children: dropped)
  }
  return out;
}

/** The longest real ad is about 45,000 characters. */
const MAX_LENGTH = 300_000;

/** Third-party HTML -> safe HTML for a job description. */
export function sanitizeJobHtml(html: string | null | undefined): string {
  if (!html) return "";
  const mark = FULL_AD_MARK.exec(html)?.[0] ?? "";
  // htmlparser2, not the parser of a browser: that one repeats open tags and compares every attribute with every other, so a
  // small ad could keep the app busy for minutes. What comes out is built from the lists above, whatever the parser made of it.
  const $ = load(html.slice(mark.length, MAX_LENGTH).toWellFormed(), { xml: { xmlMode: false, decodeEntities: true } }, false);
  return mark + render($.root().contents().toArray() as unknown as Node[]);
}
