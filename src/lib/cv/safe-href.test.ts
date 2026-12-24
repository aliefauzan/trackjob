import { describe, expect, it } from "vitest";
import { renderCv2Html, type Cv2 } from "./cv2";
import { renderCvHtml } from "./render";
import { cvSchema } from "../types";
import { fullLink, safeHref } from "./safe-href";

describe("safeHref", () => {
  it("keeps web and mail links and completes a bare domain", () => {
    expect(safeHref("https://a.co/x")).toBe("https://a.co/x");
    expect(safeHref("mailto:me@example.com")).toBe("mailto:me@example.com");
    expect(safeHref("linkedin.com/in/x")).toBe("https://linkedin.com/in/x");
  });
  it.each(["javascript:alert(1)", " JaVaScRiPt:alert(1)", "java\nscript:alert(1)", "data:text/html,x", "vbscript:x", "//evil.co", "/jobs/1", ""])("refuses %j", (u) => {
    expect(safeHref(u)).toBeNull();
  });
  it("neither CV layout writes a script link", () => {
    const bad = "javascript:alert(1)";
    const cv2: Cv2 = {
      meta: { lang: "en", fileName: "x" },
      header: { name: "N", contacts: [{ text: "Portfolio", url: bad }] },
      sections: [{ title: "P", type: "entries", items: [{ title: "T", date: "", link: { text: "Demo", url: bad } }] }],
    };
    const cv = cvSchema.parse({ name: "N", contact: { links: [{ label: "Web", url: bad }] }, projects: [{ name: "P", url: bad }] });
    for (const html of [renderCv2Html(cv2), renderCvHtml(cv)]) {
      expect(html).not.toMatch(/href="\s*javascript/i);
      expect(html).toContain("N");
    }
  });
});

describe("fullLink", () => {
  it("adds https:// to a link the way CVs write it", () => {
    expect(fullLink(" github.com/rani ")).toBe("https://github.com/rani");
    expect(fullLink("www.linkedin.com/in/rani")).toBe("https://www.linkedin.com/in/rani");
  });
  it("keeps a full link, an empty field and text that is no link", () => {
    expect(fullLink("https://rani.dev")).toBe("https://rani.dev");
    expect(fullLink("")).toBe("");
    expect(fullLink("belum ada")).toBe("belum ada");
  });
});
