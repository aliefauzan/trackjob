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
      if (!leavesTo(e) || window.confirm("Ketikan lo belum disimpan. Kalau pindah sekarang, ketikannya hilang. Tetap pindah?")) return;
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
