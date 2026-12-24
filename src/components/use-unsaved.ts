"use client";

import { useEffect, useState } from "react";

/** Where a click on a link takes this page, or null when the page stays: another tab, a download, a jump on the page. */
export function leavesTo(e: MouseEvent): string | null {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || a.target === "_blank" || a.hasAttribute("download") || a.origin !== location.origin || a.pathname.startsWith("/api/")) return null;
  if (a.pathname === location.pathname && a.search === location.search && a.hash) return null;
  return a.pathname + a.search + a.hash;
}

/** The click that got a "yes". A page can hold two editors with unsaved text, and one click is one question. */
let agreed: Event | null = null;

/** Whether a click may go through: it asks first when the click takes the page, and the unsaved text, away. */
export function mayLeave(e: MouseEvent): boolean {
  if (e === agreed || !leavesTo(e)) return true;
  if (!window.confirm("Ketikan lo belum disimpan. Kalau pindah sekarang, ketikannya hilang. Tetap pindah?")) return false;
  agreed = e;
  return true;
}

/**
 * Tracks whether a form's value differs from what was last saved, and asks before
 * leaving the page with unsaved edits. Call markSaved(value) after a successful save, or pass what is `stored`.
 */
export function useUnsaved(current: string, stored?: string) {
  const [saved, setSaved] = useState(current);
  const dirty = current !== (stored ?? saved);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    // A menu or tab link does not unload the page, so the browser asks nothing. Capture on window: before Next's own link handler.
    const click = (e: MouseEvent) => {
      if (mayLeave(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("beforeunload", warn);
    window.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("click", click, true);
    };
  }, [dirty]);
  return { dirty, markSaved: setSaved };
}
