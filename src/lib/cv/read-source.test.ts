import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { cvSourceKind, docxText, googleDocExportUrl } from "./read-source";

const ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde";

/** A minimal zip with one deflated file, as Word writes it. */
function zipOf(name: string, content: string): Buffer {
  const data = zlib.deflateRawSync(Buffer.from(content));
  const n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt16LE(n.length, 28);
  central.writeUInt32LE(0, 42);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + n.length, 12);
  eocd.writeUInt32LE(local.length + n.length + data.length, 16);
  return Buffer.concat([local, n, data, central, n, eocd]);
}

describe("googleDocExportUrl", () => {
  it("exports the whole Doc for a plain link", () => {
    expect(googleDocExportUrl(`https://docs.google.com/document/d/${ID}/edit`)).toBe(`https://docs.google.com/document/d/${ID}/export?format=txt`);
  });
  it("keeps the tab, from the query or the hash", () => {
    expect(googleDocExportUrl(`https://docs.google.com/document/d/${ID}/edit?tab=t.abc123`)).toContain("&tab=t.abc123");
    expect(googleDocExportUrl(`https://docs.google.com/document/d/${ID}/edit#tab=t.abc123`)).toContain("&tab=t.abc123");
  });
  it("accepts the address without https://", () => {
    expect(googleDocExportUrl("docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit")).toContain("https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/export");
  });
  it("rejects other sites, http and look-alike hosts", () => {
    expect(googleDocExportUrl(`http://docs.google.com/document/d/${ID}/edit`)).toBeNull();
    expect(googleDocExportUrl(`https://docs.google.com.evil.test/document/d/${ID}/edit`)).toBeNull();
    expect(googleDocExportUrl("https://docs.google.com/spreadsheets/d/abc")).toBeNull();
    expect(googleDocExportUrl("~/Downloads/cv.pdf")).toBeNull();
  });
  it("drops a tab value that is not a tab id", () => {
    expect(googleDocExportUrl(`https://docs.google.com/document/d/${ID}/edit?tab=x%26format%3Dpdf`)).toBe(`https://docs.google.com/document/d/${ID}/export?format=txt`);
  });
});

describe("cvSourceKind", () => {
  it("knows each supported source", () => {
    expect(cvSourceKind(`https://docs.google.com/document/d/${ID}/edit`)).toBe("gdoc");
    expect(cvSourceKind("/tmp/CV.PDF")).toBe("pdf");
    expect(cvSourceKind("/tmp/cv.docx")).toBe("docx");
    expect(cvSourceKind("/tmp/cv.txt")).toBe("text");
  });
  it("rejects other links and old Word files", () => {
    expect(cvSourceKind("https://example.com/cv.pdf")).toBeNull();
    expect(cvSourceKind("/tmp/cv.doc")).toBeNull();
  });
});

describe("docxText", () => {
  it("reads paragraphs, tabs and entities", () => {
    const xml = '<w:document><w:body><w:p><w:r><w:t>Sari Wijaya</w:t></w:r></w:p><w:p><w:r><w:t>R&amp;D</w:t><w:tab/><w:t>2024 &#8211; 2026</w:t></w:r></w:p></w:body></w:document>';
    expect(docxText(zipOf("word/document.xml", xml))).toBe("Sari Wijaya\nR&D\t2024 – 2026");
  });
  it("gives a clear error for a file that is not a .docx", () => {
    expect(() => docxText(Buffer.from("not a zip"))).toThrow(/File Word/);
    expect(() => docxText(zipOf("other.xml", "<a/>"))).toThrow(/File Word/);
  });
});
