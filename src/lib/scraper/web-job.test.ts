import { describe, expect, it } from "vitest";
import { mapWeb } from "./sources";
import { isClosedPage, isCourse, isListPage, readDate, webJobFields } from "./web-job";

const web = (url: string, title: string, description: string) => mapWeb({ url, title, description }, "agentreach", "q");

describe("isCourse", () => {
  it("is a page that sells lessons, not work at a school and not an internship", () => {
    expect(isCourse("IT Bootcamp Software Developer", "")).toBe(true);
    expect(isCourse("Golang Backend Engineer", "Program Backend Golang membekali kamu pemahaman backend.")).toBe(true);
    for (const t of ["Bootcamp Digital Marketing", "Digital Marketing Bootcamp Batch 12", "Bootcamp Product Manager", "Kursus Admin Perkantoran"]) expect(isCourse(t, "")).toBe(true);
    for (const t of ["Bootcamp Instructor Web Development", "Bootcamp Manager", "Admin Bootcamp"]) expect(isCourse(t, "")).toBe(false);
    expect(isCourse("Backend Developer Intern", "Program ini membekali kamu dengan pengalaman kerja.")).toBe(false);
    expect(isCourse("Software Engineer", "Program magang ini akan membekali peserta dengan pengalaman kerja nyata.")).toBe(false);
  });
});

describe("isListPage", () => {
  it.each([
    "515 Platform Engineering Jobs in Indonesia: Latest Platform Engineering Jobs Vacancies in Indonesia 19 December 2026",
    "54 backend engineer jobs in Indonesia (Dec 2026)",
    "Remote Software Engineer Jobs in Indonesia",
    "Lowongan Kerja Software Engineer Desember 2026",
    "Lowongan Backend Developer Terbaru di Indonesia",
    "DevOps Engineer Jobs November 2026",
  ])("%s", (t) => expect(isListPage(t)).toBe(true));
  it.each(["Backend Engineer", "Lowongan Cloud Engineer di PT. Contoh, Jakarta Selatan", "iOS Developer - Acme is hiring a iOS Developer in Jakarta and more jobs"])("not %s", (t) => expect(isListPage(t)).toBe(false));
});

describe("isClosedPage", () => {
  const now = new Date("2026-12-24T08:00:00Z");
  it("reads the last day to apply, which still counts", () => {
    expect(isClosedPage("Batas waktu lamaran 22 Des 2026", now)).toBe(true);
    expect(isClosedPage("Batas waktu lamaran 24 Des 2026", now)).toBe(false);
    expect(isClosedPage("Deadline: March 18, 2027", now)).toBe(false);
    expect(isClosedPage('"datePosted":"2026-10-07","validThrough":"2026-07-24"', now)).toBe(true);
    expect(isClosedPage("Can work with a tight deadline.\n\nClosing Date: 4 Desember 2026", now)).toBe(true);
    expect(isClosedPage("Loker telah kedaluwarsa", now)).toBe(true);
    expect(isClosedPage("Backend Engineer, Jakarta", now)).toBe(false);
  });
});

it("reads dates in both languages", () => {
  expect(["14 Desember 2026", "21 Dec 2026", "October 7, 2026", "2026-12-18", "soon"].map((d) => readDate(d)?.toISOString().slice(0, 10) ?? null)).toEqual(["2026-12-14", "2026-12-21", "2026-10-07", "2026-12-18", null]);
});

describe("mapWeb: employer, place and date from the page", () => {
  it("skips a site that posts under the names of other employers", () => {
    expect(mapWeb({ title: "Node.js Developer", url: "https://id.hine-crull-cared-exiler.com/job/node-js-developer-1", description: "Example Corp looks for a Node.js Developer." }, "agentreach", "q")).toBeNull();
  });
  it("drops list pages and expired ads", () => {
    expect(web("https://jobs.example/s", "54 backend engineer jobs in Indonesia (Dec 2026)", "x")).toBeNull();
    expect(web("https://jobs.example/1", "Backend Engineer | Example", "Batas waktu lamaran 1 Jan 2025")).toBeNull();
  });

  it("does not take the site's slogan for the employer", () => {
    const j = web("https://karirhub.kemnaker.go.id/x", "Dapatkan pekerjaan dari seluruh dunia - Karirhub | Mobile Developer", "# Mobile Developer\n\nKota Adm. Jakarta Selatan, DKI Jakarta\n\nJenis pekerjaan Contract");
    expect(j).toMatchObject({ title: "Mobile Developer", company: "karirhub.kemnaker.go.id", location: "Jakarta Selatan, DKI Jakarta" });
  });

  it("reads foundit titles", () => {
    expect(web("https://www.foundit.id/job/1", "Cloud Engineer with 2 - 4 Years of Experience at pt. contoh infotama in Indonesia", "")).toMatchObject({ title: "Cloud Engineer", company: "pt. contoh infotama" });
  });

  it("reads 'Lowongan … di …' titles", () => {
    const j = web("https://infoloker.example/1", "Lowongan Cloud Engineer di PT. Contoh Indo, Jakarta Selatan", "Jakarta Selatan, DKI Jakarta, diposting 14 Desember 2025");
    expect(j).toMatchObject({ title: "Cloud Engineer", company: "PT. Contoh Indo", location: "Jakarta Selatan", posted_at: "2025-12-14T00:00:00.000Z" });
  });

  it("reads JobLeads headings, with or without an employer", () => {
    const at = "https://www.jobleads.com/id/job/1";
    expect(web(at, "iOS Engineer — Fintech Growth & Career Path", "# iOS Engineer\n\n## PT Bank Contoh Tbk\n\n## Jawa\n\n## On-site")).toMatchObject({ title: "iOS Engineer", company: "PT Bank Contoh Tbk", location: "Jawa" });
    expect(web(at, "AI Engineer", "# AI Engineer\n\n## Jakarta Pusat\n\n## On-site")).toMatchObject({ company: "jobleads.com", location: "Jakarta Pusat" });
  });

  it("reads a labelled employer and place", () => {
    expect(web("https://loker.example/1", "Mobile Developer", "Lokasi: Central Jakarta, DKI Jakarta\n\nNama Perusahaan: PT CONTOH TEKNOLOGI")).toMatchObject({ company: "PT CONTOH TEKNOLOGI", location: "Central Jakarta, DKI Jakarta" });
  });

  it("keeps an employer it already knows", () => {
    expect(webJobFields({ title: "Backend Engineer", company: "Acme" }, "acme.example", "Company: Other")).toMatchObject({ title: "Backend Engineer", company: "Acme", location: null, postedAt: null });
  });
});
