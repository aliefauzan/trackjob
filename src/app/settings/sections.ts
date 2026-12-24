import type { ConfigKey } from "@/lib/config";

/** The settings tabs, shared by the server page, the client sections and Aktivitas. */
export const SECTIONS = [
  { key: "sources", label: "Situs loker" },
  { key: "keywords", label: "Kata kunci" },
  { key: "filters", label: "Saringan" },
  { key: "automation", label: "Otomatis" },
  { key: "ai", label: "Asisten AI" },
  { key: "notifications", label: "Notifikasi" },
] as const;
export type SectionKey = (typeof SECTIONS)[number]["key"];

/** Names from before the tabs were split, still in bookmarks and old messages. */
const OLD = new Map<string, SectionKey>([["notify", "notifications"], ["tailoring", "ai"]]);

export function sectionOf(value: unknown): SectionKey | null {
  if (typeof value !== "string") return null;
  return SECTIONS.find((s) => s.key === value)?.key ?? OLD.get(value) ?? null;
}

/** Old addresses put the section after a #, which only the browser sees. */
export function hrefFromHash(hash: string): string | null {
  if (hash === "#sources") return "/settings?tab=sources";
  if (hash === "#accounts") return "/settings?tab=sources#accounts";
  return null;
}

export function settingsTabs(active: SectionKey | "activity") {
  return [
    ...SECTIONS.map(({ key, label }) => ({ href: `/settings?tab=${key}`, label, active: active === key })),
    { href: "/activity", label: "Aktivitas", active: active === "activity" },
  ];
}

const FIELD: Partial<Record<ConfigKey, string>> = { search: "pencarian", automation: "jadwal", llm: "asisten", tailoring: "CV", notify: "Telegram" };

/** Fields that are typed by hand, under the name they have on the page. */
const NAME: Record<string, string> = {
  lightweightApiModel: "Model buat nilai loker",
  lightweightApiBaseUrl: "Alamat API buat nilai loker (diawali https://)",
  writingApiModel: "Model buat nulis",
  writingApiBaseUrl: "Alamat API buat nulis (diawali https://)",
};

/** The server answers a bad value with zod's JSON: name the field instead of printing that. */
export function saveError(key: ConfigKey, error: string): string {
  try {
    const issues = JSON.parse(error) as { path?: (string | number)[] }[];
    const paths = [...new Set(issues.map((i) => (i.path ?? []).join(".")).filter(Boolean))];
    if (paths.length) return `Ada isian ${FIELD[key] ?? ""} yang belum pas: ${paths.map((p) => NAME[p] ?? p).join(", ")}`.replace("  ", " ");
  } catch {
    // Not zod: a plain message.
  }
  return error.slice(0, 200) || "Coba lagi sebentar lagi";
}
