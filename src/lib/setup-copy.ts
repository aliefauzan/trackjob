import type { SetupStep } from "./onboarding";

export interface SetupCopy {
  title: string;
  sub: string;
  button: string;
}

const COPY: [RegExp, SetupCopy][] = [
  [/assistant/i, { title: "Pilih asisten AI", sub: "Claude Code, Codex, atau Antigravity", button: "Pilih asisten" }],
  [/master CV/i, { title: "Masukin CV lo", sub: "Upload PDF atau link Google Docs", button: "Masukin CV" }],
  [/applicant details/i, { title: "Isi data diri", sub: "Nama, email, dan nomor HP buat form lamaran", button: "Isi data diri" }],
  [/where you can work/i, { title: "Bisa kerja di mana dan kapan", sub: "Kota, remote, dan tanggal mulai", button: "Isi sekarang" }],
  [/search keywords/i, { title: "Pilih loker yang dicari", sub: "Posisi dan kota", button: "Pilih posisi" }],
  [/job sources/i, { title: "Nyalain situs loker", sub: "Sekali klik buat semua yang gratis", button: "Pilih situs" }],
  [/form questions/i, { title: "Jawab pertanyaan yang sering muncul", sub: "Minimal 8 jawaban, dipakai buat isi form", button: "Isi jawaban" }],
];

/** Setup steps come from lib/onboarding.ts with English labels. A step this list does not know keeps its own label. */
export function setupCopy(step: Pick<SetupStep, "label">): SetupCopy {
  return COPY.find(([re]) => re.test(step.label))?.[1] ?? { title: step.label, sub: "", button: "Buka" };
}
