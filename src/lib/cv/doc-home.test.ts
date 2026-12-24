import { describe, expect, it } from "vitest";
import { docHome, docLink, parseDocHome } from "./doc-home";

const ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const DOC = `https://docs.google.com/document/d/${ID}/edit`;

describe("parseDocHome", () => {
  it("reads the document and the tab from the address in the browser", () => {
    expect(parseDocHome(`${DOC}?tab=t.0#heading=h.x`)).toEqual({ url: DOC, tab: "t.0" });
    expect(parseDocHome(`docs.google.com/document/d/${ID}/edit?usp=sharing`)).toEqual({ url: DOC, tab: "" });
    expect(parseDocHome(`https://docs.google.com/document/u/1/d/${ID}/edit`)).toEqual({ url: DOC, tab: "" });
  });
  it("refuses anything that is not a Google Doc", () => {
    for (const bad of ["", "javascript:alert(1)", "https://evil.example/document/d/" + ID, "https://docs.google.com/spreadsheets/d/" + ID, "https://drive.google.com/file/d/" + ID]) expect(parseDocHome(bad)).toBeNull();
  });
});

describe("docHome", () => {
  const env = { CV_DOC_URL: DOC.replace("1Ab", "2Ab"), CV_DOC_MASTER_TAB: "t.old" };
  it("prefers the link saved in the app", () => {
    expect(docLink(docHome(`${DOC}?tab=t.new`, env))).toBe(`${DOC}?tab=t.new`);
  });
  it("falls back to .env.local, and to nothing", () => {
    expect(docHome("", env)?.tab).toBe("t.old");
    expect(docLink(docHome("", {}))).toBe("");
  });
});
