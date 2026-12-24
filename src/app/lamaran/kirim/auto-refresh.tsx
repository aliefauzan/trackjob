"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reloads the page's data while the assistant works. Pauses while the tab is hidden, and while a dialog is open: new data can take away the button that the dialog belongs to. */
export function AutoRefresh({ every = 5000 }: { every?: number }) {
  const router = useRouter();
  useEffect(() => {
    let gone = false;
    const free = () => !document.hidden && !document.querySelector("dialog[open]");
    const tick = async () => {
      if (!free()) return;
      // Ask first: a refresh without a server makes the browser leave for its own error page, and that never comes back.
      const up = await fetch("/api/tasks", { cache: "no-store" }).then((r) => r.ok, () => false);
      if (up && !gone && free()) router.refresh();
    };
    const id = setInterval(tick, every);
    document.addEventListener("visibilitychange", tick);
    return () => {
      gone = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, every]);
  return null;
}
