import { ASSISTANTS, isLoginError } from "./llm/assistant-info";
import type { TaskRow } from "./types";

/** True when a task ended with an error, or finished with every item failed (e.g. "scored 0 · failed 79"). */
export function taskFailed(task: Pick<TaskRow, "status" | "result">): boolean {
  if (task.status === "failed") return true;
  if (task.status !== "done" || !task.result) return false;
  try {
    const r = JSON.parse(task.result) as { failed?: number; scored?: number };
    return (r.failed ?? 0) > 0 && (r.scored ?? 0) === 0;
  } catch {
    return false;
  }
}

/** Errors we know, in the user's words. The first match wins. */
const KNOWN: [RegExp, string][] = [
  [/another hunt is running/i, "Ada pencarian lain yang lagi jalan. Tunggu sampai selesai."],
  [/no enabled search quer/i, "Belum ada kata kunci atau situs yang nyala. Nyalain dulu di Pengaturan."],
  [/no master cv yet|add your (master )?cv/i, "CV utama lo belum ada. Tambahin dulu di Profil."],
  [/^job \d+ not found/i, "Lokernya sudah dihapus."],
  [/^CV text is empty|that (cv )?file has no text/i, "Nggak ada teks di file itu. Kalau CV lo hasil scan atau gambar, tempel isinya sebagai teks di Profil."],
  [/found no CV in that text/i, "AI nggak nemu isi CV di situ, jadi CV lo yang sekarang nggak diubah. Cek file atau teksnya, lalu coba lagi."],
  [/no password given|PasswordException/i, "PDF-nya dikunci kata sandi. Simpan ulang tanpa kata sandi, lalu upload lagi."],
  [/invalid pdf/i, "File PDF-nya rusak atau bukan PDF. Simpan ulang sebagai PDF, lalu upload lagi."],
  [/still not signed in/i, "Login-nya belum selesai."],
  [/\b429\b|rate.?limit/i, "Situsnya lagi membatasi pencarian. Coba lagi nanti."],
  [/(usage|session|weekly|5-hour) limit|hit your limit|quota|credit balance/i, "Jatah asisten lo lagi habis. Coba lagi nanti."],
  [/timed? ?out|ETIMEDOUT/i, "Kelamaan nggak ada jawaban, jadi dihentikan."],
  [/ECONNREFUSED|ENOTFOUND|fetch failed|ECONNRESET/i, "Koneksinya putus. Cek internet dan database lo."],
];

/** A plain-language reason for a failed task, with the fix when we know it. */
export function failureReason(error: string | null | undefined): string {
  const e = (error ?? "").replace(/Claude error \(success\)/g, "Claude error");
  // Before the login check: these quote the answer, and an answer can hold any words.
  if (/gave (unexpected output|an empty answer)|doesn't match the schema|invalid structured data|returned non-JSON|error_max_structured_output_retries/.test(e)) return "Jawaban asisten nggak kebaca. Coba lagi.";
  // Also before the program check: this is a path with ".claude" in it that was not found.
  if (/job-apply-cv/.test(e)) return "Folder portfolio lo nggak ketemu atau isinya nggak lengkap. Benerin alamatnya di Pengaturan, Asisten AI, Lanjutan.";
  // Tasks keep only text, and assistant errors carry the name: "Codex error: …", "Codex CLI not found …".
  const named = Object.values(ASSISTANTS).find((a) => new RegExp(`\\b${a.short} (error|CLI)\\b`).test(e));
  if (!named && /\bAPI error 401\b/.test(e)) return "API key-nya ditolak. Cek di Pengaturan, Asisten AI.";
  if (!named && /\bAPI error 429\b/.test(e)) return "Batas API lo lagi kena, atau saldonya habis. Cek akun penyedia API lo.";
  const { short, loginCommand, installHint } = named ?? ASSISTANTS.claude;
  if (isLoginError(e) || /loggedIn/i.test(e)) return `${short} belum login. Jalanin \`${loginCommand}\` di terminal, lalu coba lagi.`;
  if (named || /\bAPI error 40[04]\b/.test(e)) {
    // Before "not found", which is about the program, and before "429", which is about the job sites.
    if (/selected model|\bmodel\b[^.]*(not exist|not supported|not found)/i.test(e)) return "Nama modelnya nggak dikenal, atau nggak termasuk paket lo. Cek di Pengaturan, Asisten AI.";
  }
  if (named && /\b429\b|rate.?limit/i.test(e)) return `Jatah ${short} lo lagi kena batas. Coba lagi nanti.`;
  if (/\bAPI error:? 5\d\d\b|overloaded/i.test(e)) return "Server AI-nya lagi penuh. Coba lagi beberapa menit lagi.";
  if (/ENOENT|not found/i.test(e) && (named || /claude/i.test(e))) return `Program ${short} nggak ketemu. Pasang dulu (${installHint}), atau isi alamatnya di Pengaturan, Asisten AI.`;
  const known = KNOWN.find(([re]) => re.test(e));
  if (known) return known[1];
  return e ? e.slice(0, 300) : "Alasannya nggak kecatat.";
}

/** What the failure card says: the same reason as Aktivitas, and where to fix it when that is the assistant's settings. */
export function failureCard(error: string | null | undefined): { text: string; fix: { href: string; label: string } | null } {
  const text = failureReason(error);
  const assistant = /^(Claude|Codex|Antigravity) belum login|Pengaturan, Asisten AI/.test(text);
  if (assistant) return { text, fix: { href: "/settings?tab=ai", label: "Buka Pengaturan, Asisten AI" } };
  return { text, fix: /^CV utama lo belum ada/.test(text) ? { href: "/profile", label: "Masukin CV" } : null };
}
