"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Coming back to a list (Find jobs, Apply, Track…) lands where you left it: same tab, sort,
 * search and page, scrolled to the same row. Each list's URL and scroll position live in
 * sessionStorage; the job page's back link and the browser's Back button both restore them.
 */

const LISTS = ["/", "/jobs", "/lamaran", "/lamaran/kirim", "/prep"];
const RESTORE = "trackjob:restore";
const FRESH_MS = 6 * 3600_000;

type Saved = { url: string; y: number; at: number };

const keyFor = (base: string) => `trackjob:list:${base}`;

function read(base: string): Saved | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(keyFor(base)) ?? "null") as Saved | null;
    return s && Date.now() - s.at < FRESH_MS ? s : null;
  } catch {
    return null;
  }
}

function save(base: string) {
  try {
    sessionStorage.setItem(keyFor(base), JSON.stringify({ url: location.pathname + location.search, y: Math.round(scrollY), at: Date.now() } satisfies Saved));
  } catch {
    /* storage full or blocked: nothing to remember */
  }
}

/** Scroll to y once the page is tall enough (rows may still be streaming in), for up to ~1.5 s. */
function scrollWhenReady(y: number) {
  let tries = 0;
  const step = () => {
    if (document.documentElement.scrollHeight - innerHeight >= y || tries++ > 90) scrollTo({ top: y, behavior: "instant" });
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/** Mounted once in the layout: remembers and restores list pages. */
export function ListMemory() {
  const pathname = usePathname();

  useEffect(() => {
    const onPop = () => sessionStorage.setItem(RESTORE, "1");
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (!LISTS.includes(pathname)) {
      // A Back that landed on another page must not restore a list opened later from the menu.
      // (The job page's back link sets the flag again when clicked.)
      sessionStorage.removeItem(RESTORE);
      return;
    }
    const base = pathname;
    const restore = sessionStorage.getItem(RESTORE);
    sessionStorage.removeItem(RESTORE);
    const saved = read(base);
    if (restore && saved && saved.url === location.pathname + location.search && saved.y > 0) scrollWhenReady(saved.y);
    else save(base);

    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      clearTimeout(timer);
      timer = setTimeout(() => save(base), 150);
    };
    // Save before a link click navigates away: by cleanup time the URL is already the next page's.
    const onClick = () => {
      if (location.pathname === base) save(base);
    };
    addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("click", onClick, true);
    return () => {
      clearTimeout(timer);
      removeEventListener("scroll", onScroll);
      document.removeEventListener("click", onClick, true);
    };
  }, [pathname]);

  return null;
}

/** "‹ Loker": back to the list as you left it, or to `href` if you came from elsewhere. */
export function BackLink({ href, label }: { href: string; label: string }) {
  const [target, setTarget] = useState(href);
  // Also when `href` changes: a job that was just sent goes back to Lamaran, no longer to Loker.
  useEffect(() => {
    const saved = read(href);
    // Reading sessionStorage needs the browser, so the remembered URL can only be set after mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTarget(saved?.url ?? href);
  }, [href]);
  return (
    <Link href={target} scroll={false} onClick={() => sessionStorage.setItem(RESTORE, "1")} className="mb-3 inline-flex items-center gap-1.5 text-[14px] font-medium text-[#45413f] hover:text-foreground max-md:min-h-10">
      <ChevronLeft aria-hidden className="size-3.5" strokeWidth={2.2} /> {label}
    </Link>
  );
}
