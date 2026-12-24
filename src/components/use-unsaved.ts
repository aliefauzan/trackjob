"use client";

import { useEffect, useState } from "react";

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
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  return { dirty, markSaved: setSaved };
}
