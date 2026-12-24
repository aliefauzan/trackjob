import { calendarDays, due, fmtDate } from "@/components/ui";
import type { NextStep } from "@/lib/applications";

/** "besok 14.45", "mulai 14.45", "telat 3 hari", "cek lagi 5 Jan"; null when there is no date to show. */
export function stepWhen({ when }: NextStep): string | null {
  if (!when) return null;
  if ("late" in when) return when.late === 0 ? "jatuh tempo hari ini" : `telat ${when.late} hari`;
  if (when.kind === "coming") return due(when.iso, true)?.text.toLowerCase() ?? null;
  const today = calendarDays(when.iso) === 0 && new Date(when.iso).toDateString() === new Date().toDateString();
  return `cek lagi ${today ? "hari ini" : fmtDate(when.iso)}`;
}

/** One line, "Ikut tes, telat 3 hari". A long text is cut, never the date after it. */
export function StepLine({ text, when }: { text: string; when: string | null }) {
  return (
    <span className="flex min-w-0" title={when ? `${text}, ${when}` : text}>
      <span className="truncate">{text}</span>
      {when && <span className="shrink-0 whitespace-pre">, {when}</span>}
    </span>
  );
}
