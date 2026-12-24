import { describe, expect, it } from "vitest";
import { checkCv2, docChanges, failureText, isCv2, quantifiedBullets, readCv2Report, renderCv2Html, type Cv2, type RequirementSpec } from "./cv2";

const cv: Cv2 = {
  meta: { layout: "cv2", lang: "en", fileName: "Umar_Muhdhor_CV_iOS_Developer", role: "iOS Developer" },
  header: {
    name: "Umar Muhdhor",
    headline: "iOS Developer",
    contacts: [{ text: "umar@example.com" }, { text: "github.com/umar", url: "https://github.com/umar" }],
    summary: "I build iOS apps with **Swift** and SwiftUI.",
  },
  sections: [
    { title: "Technical Skills", type: "skills", items: [{ label: "Mobile", value: "Swift, SwiftUI, Node.js" }] },
    {
      title: "Experience",
      type: "entries",
      items: [
        {
          title: "iOS Developer",
          org: "Acme",
          date: "Mar 2026 - Present",
          link: { text: "Google Cloud docs", url: "https://example.com/go-and-kotlin" },
          bullets: ["Shipped 2 apps to TestFlight", "Built the ARKit eye tracking loop"],
          stack: "Swift, ARKit",
        },
      ],
    },
    { title: "Awards", type: "list", items: ["Gold Medal, National Numeracy Olympiad"], columns: 2 },
  ],
};

const spec = (requirements: RequirementSpec["requirements"], constraints: RequirementSpec["constraints"] = {}): RequirementSpec => ({
  role: "iOS Developer",
  company: "Acme",
  constraints,
  requirements,
});

const req = (id: string, keywords: string[], status: "covered" | "gap" = "covered") => ({
  id,
  priority: "must" as const,
  text: `Requirement ${id}`,
  keywords,
  status,
  evidence: "test",
});

describe("checkCv2", () => {
  it("passes when every covered requirement's keywords appear", () => {
    const r = checkCv2(cv, spec([req("R1", ["Swift", "SwiftUI"]), req("R2", ["TestFlight"])]), 1);
    expect(r.pass).toBe(true);
    expect(r.covered).toBe(2);
    expect(r.supportable).toBe(2);
    expect(r.gaps).toBe(0);
    expect(r.rows.map((row) => row.status)).toEqual(["ok", "ok"]);
  });

  it("fails and names the missing keywords", () => {
    const r = checkCv2(cv, spec([req("R1", ["Swift", "Kotlin"])]), 1);
    expect(r.pass).toBe(false);
    expect(r.covered).toBe(0);
    expect(r.failures).toEqual(['R1 "Requirement R1" missing: Kotlin']);
    expect(r.rows[0]).toMatchObject({ status: "fail", missing: ["Kotlin"] });
  });

  it("matches on word boundaries so 'Go' does not match 'Google'", () => {
    expect(checkCv2(cv, spec([req("R1", ["Go"])]), 1).pass).toBe(false);
    expect(checkCv2(cv, spec([req("R1", ["Google Cloud"])]), 1).pass).toBe(true);
    expect(checkCv2(cv, spec([req("R1", ["node.js"])]), 1).pass).toBe(true);
  });

  it("ignores link URLs, which are not visible text", () => {
    expect(checkCv2(cv, spec([req("R1", ["Kotlin"])]), 1).pass).toBe(false);
  });

  it("matches case-insensitively and through **bold** markers", () => {
    expect(checkCv2(cv, spec([req("R1", ["swift"]), req("R2", ["arkit"])]), 1).pass).toBe(true);
  });

  it("counts gaps separately and never fails on them", () => {
    const r = checkCv2(cv, spec([req("R1", ["Swift"]), req("R2", ["Kubernetes"], "gap")]), 1);
    expect(r.pass).toBe(true);
    expect(r.supportable).toBe(1);
    expect(r.gaps).toBe(1);
    expect(r.rows[1].status).toBe("gap");
  });

  it("fails a covered requirement that lists no keywords", () => {
    const r = checkCv2(cv, spec([req("R1", [])]), 1);
    expect(r.pass).toBe(false);
    expect(r.failures[0]).toContain("(no keywords listed)");
  });

  it("enforces headline, fileName, lang and page constraints", () => {
    const base = [req("R1", ["Swift"])];
    expect(checkCv2(cv, spec(base, { headline: "ios developer" }), 1).pass).toBe(true);
    expect(checkCv2(cv, spec(base, { headline: "Android Developer" }), 1).failures[0]).toMatch(/headline/);
    expect(checkCv2(cv, spec(base, { fileName: "Other_Name" }), 1).failures[0]).toMatch(/fileName/);
    expect(checkCv2(cv, spec(base, { lang: "id" }), 1).failures[0]).toMatch(/lang/);
    expect(checkCv2(cv, spec(base, { maxPages: 2 }), 3).failures[0]).toBe("3 pages > maxPages 2");
    expect(checkCv2(cv, spec(base, { maxPages: 2 }), 2).pass).toBe(true);
    expect(checkCv2(cv, spec(base, { maxPages: 1 }), null).pass).toBe(true);
  });

  it("reports which bullets carry a figure", () => {
    const q = quantifiedBullets(cv);
    expect(q).toEqual({ withNumber: 1, total: 2, missing: ["Built the ARKit eye tracking loop"] });
    expect(checkCv2(cv, spec([]), 1).quantified).toEqual(q);
  });
});

describe("report helpers", () => {
  const report = { v: 2, base: "general", changes: ["Moved projects first"], spec: spec([]), check: null, revisions: 0 };

  it("isCv2 recognises the CV2 shape", () => {
    expect(isCv2(cv)).toBe(true);
    expect(isCv2({ name: "Legacy", experience: [] })).toBe(false);
    expect(isCv2(null)).toBe(false);
  });

  it("readCv2Report only accepts v2 reports", () => {
    expect(readCv2Report(JSON.stringify(report))).toEqual(report);
    expect(readCv2Report(JSON.stringify(["legacy change"]))).toBeNull();
    expect(readCv2Report("not json")).toBeNull();
    expect(readCv2Report(null)).toBeNull();
  });

  it("docChanges reads both legacy lists and v2 reports", () => {
    expect(docChanges(JSON.stringify(report))).toEqual(["Moved projects first"]);
    expect(docChanges(JSON.stringify(["a", "b"]))).toEqual(["a", "b"]);
    expect(docChanges("{broken")).toEqual([]);
    expect(docChanges(undefined)).toEqual([]);
  });
});

describe("renderCv2Html", () => {
  const html = renderCv2Html({
    ...cv,
    header: { ...cv.header, name: "<script>alert(1)</script>", headline: "iOS **Developer**" },
  });

  it("escapes user text and only allows **bold**", () => {
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("iOS <b>Developer</b>");
    expect(html).toContain("<b>Swift</b> and SwiftUI");
  });

  it("renders links, skills rows, stacks and two-column lists", () => {
    expect(html).toContain('<a href="https://github.com/umar">github.com/umar</a>');
    expect(html).toContain("<b>Mobile:</b> Swift, SwiftUI, Node.js");
    expect(html).toContain("<b>Tech:</b> Swift, ARKit");
    expect(html).toContain('<ul class="cols">');
    expect(html).toContain('<html lang="en">');
  });
});

describe("a stored report that is old or cut off", () => {
  it("gets empty parts instead of breaking the page", () => {
    expect(readCv2Report('{"v":2,"base":"x"}')).toEqual({ v: 2, base: "x", changes: [], spec: { role: "", company: "", constraints: {}, requirements: [] }, check: null, revisions: 0 });
  });
  it("shows only text as a change", () => {
    expect(docChanges('["a",{"b":1},null]')).toEqual(["a"]);
    expect(docChanges("{broken")).toEqual([]);
  });
});

it("says in Indonesian what is still missing", () => {
  const cv = { meta: { lang: "en", fileName: "A" }, header: { name: "Budi", headline: "Dev", contacts: [] }, sections: [] } as Cv2;
  const spec = { role: "", company: "", constraints: { headline: "Engineer", fileName: "B", lang: "id", maxPages: 2 }, requirements: [{ id: "R2", priority: "must", text: 'CI/CD "daily"', keywords: ["CI/CD"], status: "covered", evidence: "" }] } as RequirementSpec;
  expect(checkCv2(cv, spec, 3).failures.map(failureText)).toEqual([
    '"CI/CD "daily"" belum kejawab. Yang belum ada di CV: CI/CD',
    'Judul CV-nya "Dev", harusnya "Engineer"',
    'Nama file CV-nya "A", harusnya "B"',
    'Bahasa CV-nya "en", harusnya "id"',
    "CV-nya 3 halaman, maksimal 2",
  ]);
});
