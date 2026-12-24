export interface HuntRunOptions {
  within: "6h" | "day" | "week" | "month";
  score: boolean;
  refilter: boolean;
  top: number;
}

/** Same defaults as `pnpm hunt`: a button hunt and a terminal hunt are the same thing. */
export const DEFAULT_RUN_OPTIONS: HuntRunOptions = { within: "week", score: true, refilter: true, top: 15 };

export const WITHIN: { value: HuntRunOptions["within"]; label: string }[] = [
  { value: "6h", label: "6 jam" },
  { value: "day", label: "Hari ini" },
  { value: "week", label: "Minggu ini" },
  { value: "month", label: "Bulan ini" },
];
