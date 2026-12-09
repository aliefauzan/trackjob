import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applicantFromCv, cvFromMasterData, loadMasterData, splitList, type MasterData } from "./master-docs";

const data: MasterData = {
  name: "JANE MARIE DOE",
  contact: [
    ["Bali, Indonesia"],
    ["+62 800-0000-000"],
    ["me@example.com", "mailto:me@example.com"],
    ["LinkedIn", "https://www.linkedin.com/in/me"],
    ["GitHub", "https://github.com/me"],
  ],
  education: [["Telkom University", "Bandung, Indonesia", "Bachelor of Informatics", "Sep 2026", [["Thesis: ", "Nomad vs Kubernetes", []]], ["Benchmarked autoscaling."], "k6"]],
  experience: [["Apple Developer Academy", "Bali, Indonesia", "iOS Developer", "Mar 2026 – Present", ["Shipped Shoo."], "Swift, SwiftUI."]],
  projects: [["Shoo", [["App Store", "https://apps.apple.com/x"]], "Oct – Nov 2026", "iOS Engineer", "Live", ["Built the backend."], "Hono, Cloudflare Workers (R2, D1)."]],
  awards: [["Finalist", "Sectors Hackathon 2026", "2026"]],
  skills: [
    ["Cloud", "Google Cloud (Cloud Run, Pub/Sub), Docker."],
    ["Spoken Languages", "Indonesian (native); English (EPrT 493)."],
  ],
};

describe("splitList", () => {
  it("keeps commas inside brackets and drops the final period", () => {
    expect(splitList("Google Cloud (Cloud Run, Pub/Sub), Docker.")).toEqual(["Google Cloud (Cloud Run, Pub/Sub)", "Docker"]);
    expect(splitList(undefined)).toEqual([]);
  });
});

describe("cvFromMasterData", () => {
  it("maps the Doc data into the TrackJob CV", () => {
    const cv = cvFromMasterData(data, null);
    expect(cv.name).toBe("Jane Marie Doe");
    expect(cv.contact).toEqual({
      email: "me@example.com",
      phone: "+62 800-0000-000",
      location: "Bali, Indonesia",
      links: [
        { label: "LinkedIn", url: "https://www.linkedin.com/in/me" },
        { label: "GitHub", url: "https://github.com/me" },
      ],
    });
    expect(cv.experience[0]).toMatchObject({ start: "Mar 2026", end: "Present", bullets: ["Shipped Shoo."], tech: ["Swift", "SwiftUI"] });
    expect(cv.projects[0]).toMatchObject({ name: "Shoo", url: "https://apps.apple.com/x", description: "iOS Engineer · Oct – Nov 2026 · Live" });
    expect(cv.education[0]).toMatchObject({ end: "Sep 2026", details: ["Thesis: Nomad vs Kubernetes", "Benchmarked autoscaling."] });
    expect(cv.skills).toEqual([{ category: "Cloud", items: ["Google Cloud (Cloud Run, Pub/Sub)", "Docker"] }]);
    expect(cv.languages).toEqual(["Indonesian (native)", "English (EPrT 493)"]);
    expect(cv.achievements).toEqual(["Finalist – Sectors Hackathon 2026 (2026)"]);
  });

  it("keeps the headline and summary the Doc has no field for", () => {
    const current = cvFromMasterData(data, null);
    const cv = cvFromMasterData(data, { ...current, headline: "Backend Engineer", summary: "Builds things." });
    expect(cv).toMatchObject({ headline: "Backend Engineer", summary: "Builds things." });
  });
});

describe("applicantFromCv", () => {
  it("fills only blank applicant fields", () => {
    const cv = cvFromMasterData(data, null);
    const blank = { fullName: "", email: "kept@example.com", phone: "", city: "", linkedinUrl: "", githubUrl: "", portfolioUrl: "" };
    const next = applicantFromCv(cv, blank as never);
    expect(next).toMatchObject({ fullName: "Jane Marie Doe", email: "kept@example.com", city: "Bali", githubUrl: "https://github.com/me" });
  });
});

describe("loadMasterData", () => {
  it("reads a CommonJS data file", () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cvdata-")), "cv_master_data.js");
    fs.writeFileSync(file, `const D = ${JSON.stringify(data)};\nmodule.exports = D;\n`);
    expect(loadMasterData(file).name).toBe(data.name);
  });

  it("explains a missing path", () => {
    expect(() => loadMasterData("")).toThrow(/CV_MASTER_DATA_PATH/);
  });
});

describe("normalizeCvDocUrl", () => {
  it("accepts Google Docs links and rejects anything else", async () => {
    const { normalizeCvDocUrl } = await import("./master-docs");
    expect(normalizeCvDocUrl("https://docs.google.com/document/d/abc/edit?tab=t.1")).toBe("https://docs.google.com/document/d/abc/edit?tab=t.1");
    expect(normalizeCvDocUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeCvDocUrl("https://evil.example/docs.google.com")).toBeNull();
  });
});

describe("date ranges", () => {
  it("splits a range written without spaces", () => {
    const cv = cvFromMasterData({ ...data, experience: [["Lab", "Bandung", "Assistant", "2024–2025", [], ""]] }, null);
    expect(cv.experience[0]).toMatchObject({ start: "2024", end: "2025" });
  });
});
