"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reloads the page's data while the assistant works. Pauses while the tab is hidden, and while a dialog is open: new data can take away the button that the dialog belongs to. */
export function AutoRefresh({ every = 5000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (!document.hidden && !document.querySelector("dialog[open]")) router.refresh();
    };
    const id = setInterval(tick, every);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, every]);
  return null;
}
