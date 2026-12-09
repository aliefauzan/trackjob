import { describe, expect, it } from "vitest";
import { upgradeMarkdown } from "./markdown-html";

describe("upgradeMarkdown", () => {
  it("turns Markdown paragraphs into headings, lists, bold and links", () => {
    const html =
      "<p># iOS Developer @ Bjak </p><p>- Location: Indonesia</p><p>- Type: FullTime</p><p>### About Doit</p>" +
      "<p>We are **remote first**. See [our blog](https://example.com/blog).</p>";
    expect(upgradeMarkdown(html)).toBe(
      "<h3>iOS Developer @ Bjak</h3><ul><li>Location: Indonesia</li><li>Type: FullTime</li></ul><h4>About Doit</h4>" +
        '<p>We are <strong>remote first</strong>. See <a href="https://example.com/blog">our blog</a>.</p>',
    );
  });

  it("drops code fences and leaves plain HTML alone", () => {
    expect(upgradeMarkdown("<p>```json</p><p>text</p><p>```</p>")).toBe("<p>text</p>");
    expect(upgradeMarkdown("<p>Plain 2*3 and snake_case</p>")).toBe("<p>Plain 2*3 and snake_case</p>");
    expect(upgradeMarkdown("<ul><li>Go</li></ul>")).toBe("<ul><li>Go</li></ul>");
  });
});
