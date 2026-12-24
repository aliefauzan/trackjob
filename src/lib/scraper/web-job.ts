/**
 * The fields of a job page that web search found. The page title often names the job site instead of the
 * employer ("Dapatkan pekerjaan dari seluruh dunia - Karirhub"), so the employer, the place and the dates
 * are read from the page text where the site prints them in a fixed way. What it cannot read stays unknown.
 */

const MONTHS = ["jan", "feb", "mar", "apr", "mei|may", "jun", "jul", "agu|aug", "sep", "okt|oct", "nov", "des|dec"].map((m) => new RegExp(`^(${m})`, "i"));

/** "10 Desember 2026", "21 Dec 2026", "March 18, 2027", "2026-12-18" as a date (UTC midnight). */
export function readDate(text: string): Date | null {
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text);
  if (iso) return new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3]));
  const dmy = /\b(\d{1,2}) ([a-z]+) (\d{4})\b/i.exec(text);
  const mdy = /\b([a-z]+) (\d{1,2}), (\d{4})\b/i.exec(text);
  const [day, name, year] = dmy ? [dmy[1], dmy[2], dmy[3]] : mdy ? [mdy[2], mdy[1], mdy[3]] : [];
  const month = name ? MONTHS.findIndex((re) => re.test(name)) : -1;
  return month < 0 ? null : new Date(Date.UTC(Number(year), month, Number(day)));
}

/** "515 Platform Engineering Jobs in Indonesia", "Lowongan Kerja DevOps Engineer Desember 2026": a page of many jobs. */
export function isListPage(title: string): boolean {
  return (
    /^\d[\d.,]*\+?\s.*\b(jobs?|lowongan|loker|vacanc(y|ies))\b/i.test(title) ||
    /\b(jobs|vacancies) (in|di)\b/i.test(title.replace(/\band more jobs\b.*/i, "")) ||
    /^(lowongan|loker)\b.*(\bterbaru\b|\b(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember) \d{4}\b)/i.test(title) ||
    /\bjobs [a-z]+ \d{4}$/i.test(title)
  );
}

/**
 * Work at a school, or work where you learn: "Bootcamp Instructor", "Program magang ini membekali kamu …".
 * Not "marketing", "admin" or "product manager" alone: "Bootcamp Digital Marketing" teaches those.
 */
const COURSE_WORK = /\b(instructor|instruktur|mentor|teacher|pengajar|tutor|trainer|coordinator|koordinator|staff|executive|magang|intern(?:ship)?|trainee|apprentice(?:ship)?)\b|\bbootcamp (?:program )?(?:manager|admin)\b|\badmin bootcamp$/i;

/** Sells or gives lessons instead of a job: "Bootcamp Data", "Program Backend Golang membekali kamu …". */
export function isCourse(title: string, text: string): boolean {
  if (COURSE_WORK.test(title)) return false;
  const lessons = /\bprogram\b[^\n.]{0,60}\bmembekali (?:kamu|anda|peserta)\b/i.exec(text);
  return /\b(bootcamp|kursus|kelas online)\b/i.test(title) || (!!lessons && !COURSE_WORK.test(lessons[0]));
}

/** Closed, or the last day to apply has passed. */
export function isClosedPage(text: string, now: Date = new Date()): boolean {
  if (/\b(telah|sudah) kedaluwarsa\b|no longer accepting applications|this job (has )?expired|lowongan (ini )?((sudah|telah) )?ditutup/i.test(text)) return true;
  const last = [...text.matchAll(/(?:batas (?:waktu )?(?:lamaran|melamar)|deadline|closing date|tanggal berakhir|end date|validThrough)\W*([^\n]{8,30})/gi)].map((m) => readDate(m[1])).find(Boolean);
  // The whole last day still counts.
  return !!last && last.getTime() + 86_400_000 < now.getTime();
}

const PLACE_END = /,\s*(?:indonesia|(?:dki )?jakarta|jawa \w+|(?:west|central|east) java|banten|bali|di yogyakarta|yogyakarta|sumatera \w+|sulawesi \w+|kalimantan \w+)$/i;
const CITY = String.raw`(?:indonesia|(?:(?:south|north|west|east|central) )?jakarta(?: (?:selatan|utara|barat|timur|pusat|raya))?|bandung|surabaya|yogyakarta|semarang|tangerang(?: selatan)?|bekasi|bogor|depok|bali|denpasar|medan|makassar)`;
/** "Jakarta", "Hybrid (Jakarta, Indonesia)", "Kota Tangerang, Banten", but not "Indonesia Digital" or "indonesia.example.com". */
const isPlace = (s: string) => new RegExp(`^(?:${CITY}|(?:remote|hybrid|on-?site)\\b.*)$`, "i").test(s) || (PLACE_END.test(s) && s.split(",")[0].split(" ").length <= 3);
const isMode = (s: string) => /^(on-?site|hybrid|remote)$/i.test(s);
const tidy = (s: string) => s.replace(/\*+/g, "").replace(/\s+/g, " ").trim();

/** Site names and page labels that end up as the "company". */
const SITE_NAME = /^dapatkan pekerjaan dari|^(karir|careers?|jobs? indonesia|detail (career|lowongan)|job detail|full time|part time)\b/i;

function label(text: string, names: string): string | null {
  const m = new RegExp(`^[\\s*#-]*(?:${names})[\\s*]*:[\\s*]*(\\S.{1,79})$`, "im").exec(text);
  return m ? tidy(m[1]) : null;
}

const isJobLeads = (host: string) => /(^|\.)jobleads\.com$/.test(host);

/** The employer as the page prints it: a "Company:" line, JobLeads' second heading, or a PT/CV name next to the title. */
function companyInText(text: string, host: string): string | null {
  const named = label(text, "nama perusahaan|perusahaan|company|listing for");
  if (named) return named;
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const at = lines.findIndex((l) => /^# /.test(l));
  if (at < 0) return null;
  const near = lines.slice(at + 1, at + 4);
  // JobLeads: "## employer", "## place", "## On-site". Without an employer the place comes first.
  if (isJobLeads(host)) return /^## /.test(near[0] ?? "") && !isMode(tidy((near[1] ?? "").replace(/^## /, ""))) ? tidy(near[0].slice(3)) : null;
  const legal = near.map((l) => tidy(l.replace(/^#+ /, ""))).find((l) => l.length <= 80 && /^(PT|CV)\b|, PT$/.test(l));
  return legal ?? null;
}

function placeInText(text: string, host: string): string | null {
  const named = label(text, "lokasi|locations?");
  if (named) return named.split(" — ")[0];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 15);
  if (isJobLeads(host)) {
    const at = lines.findIndex((l) => /^# /.test(l));
    const [first, second] = lines.slice(at + 1, at + 3).map((l) => tidy(l.replace(/^## /, "")));
    if (at >= 0 && first && second) return isMode(second) ? first : second;
  }
  return lines.map((l) => tidy(l.replace(/^[^\p{L}]+/u, "").replace(/^((job )?location|job in) /i, "").replace(/^Kota Adm\. /, ""))).find((l) => l.length <= 60 && !/^#/.test(l) && PLACE_END.test(l) && isPlace(l)) ?? null;
}

export interface WebJobFields {
  title: string;
  company: string;
  location: string | null;
  postedAt: string | null;
}

/** Clean the title and company of a web result with what the page itself says. `host` is the fallback company. */
export function webJobFields(raw: { title: string; company: string }, host: string, text: string): WebJobFields {
  let title = raw.title.replace(/ with \d+ ?- ?\d+ years? of experience$/i, "").replace(/ - .{2,80} is hiring an? .*$/i, "").replace(/^job application for /i, "");
  const withYears = title !== raw.title && / with \d/.test(raw.title);
  // Tech in Asia, IBM and place names glued to the company.
  let company = raw.company.replace(/ - Tech in Asia$/i, "").replace(/^\d{4,} - /, "").replace(/\s+[–-]\s+[^–-]+, Indonesia$/i, "");
  let location: string | null = null;
  // foundit and Monster: "Go Developer with 2 - 4 Years of Experience at Acme in Indonesia".
  if (withYears) company = company.replace(/ in [A-Z][\w, ]*$/, "");
  const placeFirst = new RegExp(`^(${CITY}) - (.+)$`, "i").exec(company);
  if (placeFirst) [location, company] = [placeFirst[1], placeFirst[2]];

  const advert = /^(?:lowongan|loker)(?: pekerjaan| kerja)?\s+(.+)$/i.exec(title);
  if (advert) title = advert[1];
  const unknown = (c: string) => !c || c.toLowerCase() === host.toLowerCase() || isJobLeads(host) || SITE_NAME.test(c) || isPlace(c);
  const di = /^(.{3,}?) di (\S.+)$/.exec(title);
  if (di && (advert || unknown(company))) {
    title = di[1];
    const [name, ...rest] = di[2].split(",");
    company = name.trim();
    if (rest.length) location = rest.join(",").trim();
  }
  if (unknown(company)) {
    if (isPlace(company)) location ??= company;
    company = companyInText(text, host) ?? host;
  }
  // An absolute date only: "2 hours ago" counts from the day the search engine read the page, which we do not know.
  const posted = /(?:diposting|posted|published|date created)\b[\s*:]*(?:on )?([^\n]{8,24})/i.exec(text);
  const date = posted && readDate(posted[1]);
  return { title: title.trim(), company: company.trim(), location: location ?? placeInText(text, host), postedAt: date && date.getTime() <= Date.now() ? date.toISOString() : null };
}
