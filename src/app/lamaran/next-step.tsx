import { calendarDays, due, fmtDate } from "@/components/ui";
import type { NextStep } from "@/lib/applications";

/** "Interview, besok 14.45" / "Ikut tes, telat 3 hari" / "Tunggu hasil, cek lagi 5 Jan" */
export function stepText({ text, when }: NextStep): string {
  if (!when) return text;
  if ("late" in when) return `${text}, ${when.late === 0 ? "jatuh tempo hari ini" : `telat ${when.late} hari`}`;
  if (when.kind === "coming") return `${text}, ${due(when.iso)?.text.toLowerCase() ?? ""}`;
  return calendarDays(when.iso) === 0 && new Date(when.iso).toDateString() === new Date().toDateString() ? `${text}, cek lagi hari ini` : `${text}, cek lagi ${fmtDate(when.iso)}`;
}
