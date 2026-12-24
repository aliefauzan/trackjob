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

  it("reads an ad that is made to be slow or broken", () => {
    const start = performance.now();
    expect(sanitizeJobHtml(`<p>Role</p>${"<div>".repeat(200_000)}`)).toContain("<p>Role</p>");
    expect(performance.now() - start).toBeLessThan(8_000);
    // Half an emoji at the start of a text made the parser throw, and the job was lost.
    expect(sanitizeJobHtml(`<p>${"\udc00".repeat(3)}Role</p>`)).toContain("Role");
  });

  it("handles empty input", () => {
    expect(sanitizeJobHtml(null)).toBe("");
    expect(sanitizeJobHtml("")).toBe("");
  });
});
