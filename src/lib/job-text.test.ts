import { describe, expect, it } from "vitest";
import { eventLine, fitTag, jobLevel, jobType, messageTitle, noteText, pay, place, skipReason, foundVia } from "./job-text";

describe("skipReason", () => {
  it.each([
    ['title contains "Senior"', "Judul ada kata Senior"],
    ['asks for 5+ years ("…5+ years of experience…")', "Minta 5 tahun pengalaman"],
    ["posted more than 30 days ago", "Udah lebih dari 30 hari"],
    ["posted over 30 days ago", "Udah lebih dari 30 hari"],
    ['remote region "USA" excludes you', "Remote khusus USA"],
    ["LinkedIn: no longer accepting applications", "Lokernya udah tutup"],
    ["Threads: not a hiring post", "Bukan iklan loker"],
    ["skor rating Claude < 60 (hunt 19 Des)", "Nilai AI di bawah 60%"],
    ['Re-filter: seniority "Director"', "Levelnya Director"],
    [null, "Lo lewati sendiri"],
  ])("%s", (raw, out) => expect(skipReason(raw)).toBe(out));

  it("shows a reason typed by hand as it is", () => {
    expect(skipReason("Khusus warga AS")).toBe("Khusus warga AS");
  });
});

describe("eventLine", () => {
  it("says stage moves, ratings and sources in plain words", () => {
    expect(eventLine({ type: "stage", to_stage: "shortlisted", message: "Match score 85" })).toEqual({ text: "Dinilai AI, 85% cocok" });
    expect(eventLine({ type: "stage", to_stage: "interview_hr", message: null })).toEqual({ text: "Pindah ke Interview HR" });
    expect(eventLine({ type: "stage", to_stage: "rejected", message: "Gmail 18 Des" })).toEqual({ text: "Pindah ke Ditolak. Gmail 18 Des" });
    // Lines TrackJob writes itself, so never in terminal English.
    for (const [message, text] of [
      ["Marked applied from the browser extension", "Lamaran terkirim, dicatat dari ekstensi"],
      ["Tailored CV (coverage 12/14, 1 gap(s)) + cover letter generated", "CV dan surat jadi, 12 dari 14 syarat kejawab, siap dikirim"],
      ["Expired: LinkedIn: no longer accepting applications", "Dilewati: Lokernya udah tutup"],
      ["Closed on LinkedIn (no longer accepting applications)", "Dilewati: Lokernya udah tutup"],
      ["not reviewed within 14 days", "Dilewati: Nggak lo cek selama 14 hari"],
    ]) expect(eventLine({ type: "stage", to_stage: "skipped", message })).toEqual({ text });
    expect(eventLine({ type: "stage", to_stage: null, message: "Rejected (email)" })).toEqual({ text: "Rejected (email)" });
    expect(eventLine({ type: "system", to_stage: null, message: "Found via jobstreet" })).toEqual({ text: "Ketemu di JobStreet" });
    expect(eventLine({ type: "system", to_stage: null, message: 'Auto-skipped: title contains "Lead"' })).toEqual({ text: "Dilewati: Judul ada kata Lead" });
  });

  it("keeps the machine's own words for a failure apart", () => {
    expect(eventLine({ type: "system", to_stage: null, message: "Scoring failed: timeout" })).toEqual({ text: "Gagal dinilai AI", error: "timeout" });
  });

  it("never touches a note", () => {
    expect(eventLine({ type: "note", to_stage: null, message: "Found via manual" }).text).toBe("Found via manual");
  });
});

describe("place", () => {
  it.each([
    ["Jakarta, Jakarta, Indonesia", "Jakarta"],
    ["Jakarta, Jakarta, Indonesia (Remote)", "Jakarta (remote)"],
    ["Denpasar, Bali", "Denpasar, Bali"],
    ["Indonesia", "Indonesia"],
    ["See posting", null],
    ["", null],
    ["Jakarta Selatan · Indonesia · on Site", "Jakarta Selatan (di kantor)"],
    ["Kuala Lumpur · Malaysia · hybrid", "Kuala Lumpur, Malaysia (hybrid)"],
    ["Remote · Kab. Bantul, DI Yogyakarta", "Kab. Bantul, DI Yogyakarta (remote)"],
    ["Remote · Anywhere in the World, 🇨🇦 Canada", "Remote, seluruh dunia"],
    ["Remote · location not stated", "Remote"],
    ["Remote (see post)", "Remote"],
    ["Bandung, Jawa Barat · onsite ID", "Bandung, Jawa Barat (di kantor)"],
    ["Singapore, Singapore · Singapore", "Singapore"],
    ["Sweden (Remote) · Canada (Remote)", "Sweden, Canada (remote)"],
  ])("%s", (raw, out) => expect(place(raw)).toBe(out));

  it("keeps only the first part when short", () => {
    expect(place("Jakarta Utara, Jakarta Raya", true)).toBe("Jakarta Utara");
    expect(place("Jakarta Barat, DKI Jakarta (hybrid)", true)).toBe("Jakarta Barat (hybrid)");
    expect(place("Remote · Bhutan, Brazil, India, Indonesia, Malaysia", true)).toBe("Indonesia dan 4 negara lain (remote)");
  });
});

describe("pay", () => {
  it.each([
    ["Rp 5.000.000 – Rp 6.500.000 per month", "Rp 5–6,5 juta per bulan"],
    ["Rp 3.4–3.6 jt /month", "Rp 3,4–3,6 juta per bulan"],
    ["Rp 7–15 jt /month", "Rp 7–15 juta per bulan"],
    ["Gaji: Rp 10 jt-Rp 15 jt", "Rp 10–15 juta"],
    ["IDR 6,000,000.00/mo - IDR 7,000,000.00/mo", "Rp 6–7 juta per bulan"],
    ["USD 20–100/hr", "USD 20–100 per jam"],
    ["Compensation: $50 - $100/hour", "$50 - $100 per jam"],
    ["Compensation Range: $140K - $160K", "$140K - $160K"],
    ["Rp 8.000.000 - 12,000,000 per month", "Rp 8–12 juta per bulan"],
    ["Salary IDR 8,000,000 to 11,000,000 per month", "Rp 8–11 juta per bulan"],
    ["€3,000.00/month - €5,000.00/month", "€3,000 - €5,000 per bulan"],
    ["Asked: USD 1000/month", "Diminta USD 1000 per bulan"],
    ["Rp 12.750.000 per month", "Rp 12,75 juta per bulan"],
    ["Gaji: Rp 8.000.000 - Rp 8.000.000 / monthly", "Rp 8 juta per bulan"],
    ["Rp 2.8-2.8 jt", "Rp 2,8 juta"],
    ["USD 85–85 /hour", "USD 85 per jam"],
    ["Salary Range: $115,200—$162,000 USD", "$115,200—$162,000 USD"],
    ["Rp 5-5.5 jt", "Rp 5-5,5 juta"],
    ["Salary/Wage Range or Industry Benchmark: 6000000 - 12500000 IDR Monthly IDR 6000000.00 12500000.00", "Rp 6–12,5 juta per bulan"],
    ["IDR 8,000,000.00/yr - IDR 8,900,000.00/yr", "Rp 8–8,9 juta per tahun"],
    ["$140,000.00/yr - $180,000.00/yr", "$140,000 - $180,000 per tahun"],
    [null, null],
  ])("%s", (raw, out) => expect(pay(raw)).toBe(out));
});

it("names job types and levels", () => {
  expect([jobType("Full time"), jobType("Contract/Temp"), jobType("Internship"), jobType("Freelance / contract"), jobType(null)]).toEqual(["Full-time", "Kontrak", "Magang", "Freelance, kontrak", null]);
  expect([jobType("FULL_TIME"), jobType("full Time"), jobType("Casual/Vacation"), jobType("Volunteer"), jobType("Other")]).toEqual(["Full-time", "Full-time", "Kerja lepas", "Sukarela", null]);
  expect([jobLevel("Entry level"), jobLevel("Not Applicable"), jobLevel(null)]).toEqual(["Pemula", null, null]);
});

it("translates estimate tags but not skills", () => {
  expect([fitTag("asks 3+ yrs"), fitTag("role: backend"), fitTag("PostgreSQL")]).toEqual(["Minta 3 tahun pengalaman", "Posisi backend", "PostgreSQL"]);
});

it("splits a stored message title into its kind and subject", () => {
  expect(messageTitle("follow up: Backend Engineer application")).toEqual({ title: "Tanya hasil", subject: "Backend Engineer application" });
  expect(messageTitle("Application email: Hello")).toEqual({ title: "Email lamaran", subject: "Hello" });
  expect(messageTitle("Catatan: bebas")).toEqual({ title: "Catatan: bebas", subject: null });
});

it("translates only its own default note", () => {
  expect(noteText("Follow up if there is no reply")).toBe("Follow-up kalau belum ada balasan");
  expect(noteText("Follow up Sarah")).toBe("Follow up Sarah");
  expect(noteText("Waiting for reply")).toBe("Nunggu balasan");
});

it("talks to the reader in a note that an assistant wrote about the user", () => {
  expect(noteText('User klik "Lanjut". Tinggal user submit. User: Kirim')).toBe('Lo klik "Lanjut". Tinggal lo submit. Lo: Kirim');
  // The hiring manager is also called "user".
  expect(noteText("Tunggu interview user, minggu depan")).toBe("Tunggu interview user, minggu depan");
});

describe("foundVia", () => {
  it("says it in plain words", () => {
    expect(foundVia("Added by hand · dari teman")).toBe("Ditambah sendiri · dari teman");
    expect(foundVia("Backend Engineer @ Indonesia · past 24h")).toBe("Backend Engineer di Indonesia, 24 jam terakhir");
    expect(foundVia("Golang @ Jakarta (remote) · signed in")).toBe("Golang di Jakarta (remote), pakai login lo");
    expect(foundVia(" ")).toBeNull();
  });
});

it("shows the salary line of a note in Indonesian", () => {
  expect(noteText("Lewat Rina\nSalary asked: 7000000")).toBe("Lewat Rina\nGaji yang lo isi di form: 7000000");
});

it("says where in plain words, also for odd spellings", () => {
  expect(place("Remote · almost anywhere")).toBe("Remote, hampir seluruh dunia");
  expect(place("Jakarta, , Indonesia | ID")).toBe("Jakarta");
});

it("tells in Riwayat that a CV from the portfolio is ready", () => {
  const line = (message: string) => eventLine({ type: "stage", to_stage: "ready", message }).text;
  expect(line("Tailored CV (coverage 5/7, 2 unresolved, 1 gap(s)) + cover letter generated")).toBe("CV dan surat jadi, 5 dari 7 syarat kejawab, siap dikirim");
  expect(line("Tailored CV (not checked) + cover letter generated")).toBe("CV dan surat jadi, siap dikirim");
  expect(line("Tailored CV + cover letter generated")).toBe("CV dan surat jadi, siap dikirim");
});
