/** Filter reasons ("title contains …", "remote region … excludes you") in a few plain groups for the user. */

export const DROP_GROUPS = {
  title: "Judul nggak cocok",
  old: "Sudah kelamaan",
  senior: "Level senior atau manajer",
  country: "Khusus negara lain",
  years: "Minta pengalaman lebih",
  onsite: "Bukan remote",
  closed: "Sudah ditutup",
  other: "Alasan lain",
} as const;
export type DropGroup = keyof typeof DROP_GROUPS;

const SENIOR = /\b(sr|senior|lead|head|staff|principal|manager|manajer|director|direktur|vp|chief|supervisor|architect|kepala)\b/;

/** First match wins. */
const RULES: [RegExp, DropGroup][] = [
  [/no longer accepting|posting removed|\bclosed\b|sudah tutup/, "closed"],
  [/^asks for|\d\+? years|\d\+? tahun/, "years"],
  [/^seniority\b/, "senior"],
  [/^not remote|\bonsite\b/, "onsite"],
  [/excludes you|citizen|work pass|sponsor|residents? only/, "country"],
  [/^posted (over|more than)|^too old|outside posted window/, "old"],
  [/^no keyword in title|^none of the required keywords|no role in title|no tech role/, "title"],
];

export function dropGroup(reason: string): DropGroup {
  const r = reason.trim().toLowerCase();
  // The word that was matched says why the title does not fit: "Senior" is a level, "Sales" is another job.
  const word = /^title contains "([^"]*)"/.exec(r)?.[1];
  if (word != null) return SENIOR.test(word) ? "senior" : "title";
  return RULES.find(([re]) => re.test(r))?.[1] ?? "other";
}

/** Adds the counts up per group, most first; "Alasan lain" always comes last. */
export function groupReasons(...tallies: Record<string, number>[]): { group: DropGroup; label: string; count: number }[] {
  const sum = new Map<DropGroup, number>();
  for (const tally of tallies) {
    for (const [reason, n] of Object.entries(tally)) {
      const g = dropGroup(reason);
      sum.set(g, (sum.get(g) ?? 0) + n);
    }
  }
  return [...sum]
    .filter(([, count]) => count > 0)
    .sort((a, b) => Number(a[0] === "other") - Number(b[0] === "other") || b[1] - a[1])
    .map(([group, count]) => ({ group, label: DROP_GROUPS[group], count }));
}
