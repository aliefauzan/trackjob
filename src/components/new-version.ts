/**
 * What an open editor does when the page brings another version of its text: "show" it, or "keep" what
 * you typed and say so. Null when there is none. Both are times in ISO form, and only a newer one counts:
 * after a save the page can still hold the version before it.
 */
export function newVersion(version: string | null, seen: string | null, edited: boolean): "show" | "keep" | null {
  if ((version ?? "") <= (seen ?? "")) return null;
  return edited ? "keep" : "show";
}

export const REPLACED = "Sudah diganti versi baru. Salin dulu ketikan lo, lalu muat ulang halamannya.";
