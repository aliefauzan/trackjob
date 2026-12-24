import { describe, expect, it } from "vitest";
import { sanitizeJobHtml } from "./sanitize-html";

describe("sanitizeJobHtml", () => {
  it("drops scripts, event handlers and dangerous elements", () => {
    const out = sanitizeJobHtml(`<p onclick="x()">Hi<script>alert(1)</script></p><img src=x onerror="alert(2)"><iframe src="https://evil"></iframe><style>p{}</style><svg onload="alert(3)"><a/></svg>`);
    expect(out).toBe("<p>Hi</p>");
  });

  it("keeps only http(s) links, with safe attributes", () => {
    expect(sanitizeJobHtml(`<a href="javascript:alert(1)">x</a>`)).toBe("x");
    expect(sanitizeJobHtml(`<a href=" JaVaScRiPt:alert(1)">x</a>`)).toBe("x");
    expect(sanitizeJobHtml(`<a href="data:text/html,hi">x</a>`)).toBe("x");
    expect(sanitizeJobHtml(`<a href="https://ex.com/a?b=1&c=2" style="x">Apply</a>`)).toBe(
      `<a href="https://ex.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer nofollow">Apply</a>`,
    );
  });

  it("escapes text, including entities that decode to markup", () => {
    expect(sanitizeJobHtml(`<p>&lt;script&gt;alert(1)&lt;/script&gt; 5 > 3</p>`)).toBe("<p>&lt;script&gt;alert(1)&lt;/script&gt; 5 &gt; 3</p>");
    expect(sanitizeJobHtml(`plain <b>bold</b>`)).toBe("plain <strong>bold</strong>");
  });

  it("keeps formatting and turns text-only divs into paragraphs", () => {
    expect(sanitizeJobHtml(`<div class="x"><h1>Role</h1><ul><li>Go</li><li><span>SQL</span></li></ul></div><div>Remote</div>`)).toBe(
      "<h3>Role</h3><ul><li>Go</li><li>SQL</li></ul><p>Remote</p>",
    );
  });

  it("keeps the full-ad marker and drops other comments", () => {
    expect(sanitizeJobHtml(`<!-- glints:full --><p>Ad</p><!-- note -->`)).toBe("<!-- glints:full --><p>Ad</p>");
    expect(sanitizeJobHtml(`<!-- glints:full --><script>x</script>`)).toBe("<!-- glints:full -->");
  });

  it("survives tags nested thousands deep and still drops scripts", () => {
    for (const tag of ["div", "span"]) {
      const out = sanitizeJobHtml(`${`<${tag}>`.repeat(6_000)}deep &lt;x&gt;<script>bad()</script>`);
      expect(out).toContain("deep &lt;x&gt;");
      expect(out).not.toContain("bad()");
    }
  });

  it("reads an ad that is made to be slow", () => {
    const many = (n: number, part: (i: number) => string) => Array.from({ length: n }, (_, i) => part(i)).join("");
    for (const [name, html] of [
      ["open tags", "<div>".repeat(200_000)],
      ["open formatting tags, each different, then paragraphs", many(4_000, (i) => `<b x=${i}>`) + "<p>x".repeat(4_000)],
      ["one tag with 200,000 attributes", `<p ${many(200_000, (i) => `a${i}=1 `)}>x</p>`],
      ["nested lists", "<ul><li>x".repeat(50_000)],
      ["links in links", '<a href="https://ex.com/">x'.repeat(20_000)],
    ]) {
      const start = performance.now();
      const out = sanitizeJobHtml(`<p>Role</p>${html}`);
      // It took half a minute and more; a busy computer needs a few seconds.
      expect(performance.now() - start, name).toBeLessThan(15_000);
      expect(out, name).toContain("<p>Role</p>");
      expect(out.length, name).toBeLessThan(3_000_000);
    }
  }, 60_000);

  it("keeps a long real ad whole, and reads half an emoji", () => {
    const ad = "<p>Requirement</p>".repeat(5_000);
    expect(sanitizeJobHtml(ad)).toBe(ad);
    expect(sanitizeJobHtml(`<p>${"\udc00".repeat(3)}Role</p>`)).toContain("Role");
  });

  it("closes what a sloppy ad leaves open, and lets no text become a tag", () => {
    expect(sanitizeJobHtml("<p>One<p>Two<ul><li>A<li>B</ul>")).toBe("<p>One</p><p>Two</p><ul><li>A</li><li>B</li></ul>");
    for (const html of ["<textarea></textarea><img src=x onerror=a()>", "<style><img src=x onerror=a()></style>", "<!--><img src=x onerror=a()>-->", "<svg><style><img src=x onerror=a()>", "<noscript><p title='</noscript><script>a()</script>'>", "<![CDATA[<script>a()</script>]]>", "&lt;script&gt;a()", "<p>&amp;lt;img&amp;gt;</p>", "<scr<script>ipt>a()</script>"]) {
      expect(sanitizeJobHtml(html), html).not.toMatch(/<(?!\/?(?:p|br|ul|ol|li|strong|em|u|h3|h4|blockquote|pre|code|a)\b)|<[^>]*\son\w+=/i);
    }
  });

  it("handles empty input", () => {
    expect(sanitizeJobHtml(null)).toBe("");
    expect(sanitizeJobHtml("")).toBe("");
  });
});
