import type { JobRow } from "./types";

/** Fields the "Ubah info" dialog may change. */
export const EDITABLE_JOB_FIELDS = [
  "url",
  "salary",
  "notes",
  "interview_at",
  "next_action_at",
  "next_action_note",
  "contact_name",
  "contact_email",
  "salary_offer",
  "waiting_on",
  "todo",
] as const;

export const TODO_MAX = 60;

export type JobFieldsResult = { ok: true; patch: Partial<JobRow> } | { ok: false; error: string };

/** Reads the dialog's form. A field that is not in the form stays as it is; an empty one is cleared. */
export function readJobFields(form: FormData): JobFieldsResult {
  const patch: Record<string, string | null> = {};
  for (const f of EDITABLE_JOB_FIELDS) {
    if (!form.has(f)) continue;
    const v = String(form.get(f) ?? "").trim();
    if (f === "url") {
      // Rendered as a link, so only web addresses. The column does not allow null.
      if (v && !/^https?:\/\//i.test(v)) return { ok: false, error: "Link loker harus diawali http:// atau https://" };
      patch.url = v;
    } else if (f === "interview_at" || f === "next_action_at") {
      const at = v ? new Date(v) : null;
      if (at && Number.isNaN(at.getTime())) return { ok: false, error: "Tanggalnya belum bener. Pilih lagi dari kalender." };
      patch[f] = at ? at.toISOString() : null;
    } else if (f === "waiting_on") {
      if (v && v !== "me" && v !== "them") return { ok: false, error: "Pilih giliran siapa: otomatis, gw, atau mereka." };
      patch.waiting_on = v || null;
    } else if (f === "todo") {
      if ([...v].length > TODO_MAX) return { ok: false, error: `Tugas maksimal ${TODO_MAX} huruf. Sekarang ${[...v].length}.` };
      patch.todo = v || null;
    } else {
      patch[f] = v || null;
    }
  }
  return { ok: true, patch: patch as Partial<JobRow> };
}
