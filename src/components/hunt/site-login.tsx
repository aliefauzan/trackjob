"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { scraperLogins, startScraperSignIn } from "@/app/actions";
import type { SessionSiteName } from "@/lib/session-status";

const LABEL: Record<SessionSiteName, string> = { threads: "Threads", linkedin: "LinkedIn" };
/** `pnpm signin` waits this long for the user before it closes the window. */
const WAIT_MS = 10 * 60_000;

/**
 * Opens the site's login page in TrackJob's own browser on the computer TrackJob runs on (the same
 * as Pengaturan does) and waits until the user has signed in there.
 */
export function SiteLogin({ site, short, onDone }: { site: SessionSiteName; short?: boolean; onDone: () => void }) {
  const [phase, setPhase] = useState<"idle" | "opening" | "waiting" | "error">("idle");

  useEffect(() => {
    if (phase !== "waiting") return;
    const until = Date.now() + WAIT_MS;
    const id = setInterval(async () => {
      if (Date.now() > until) return setPhase("idle");
      const info = await scraperLogins().catch(() => null);
      if (info?.status[site]?.signedInAt) onDone();
    }, 3000);
    return () => clearInterval(id);
  }, [phase, site, onDone]);

  const open = async () => {
    setPhase("opening");
    const res = await startScraperSignIn(site).catch(() => ({ ok: false as const }));
    setPhase(res.ok ? "waiting" : "error");
  };

  return (
    <div className="flex flex-wrap items-center justify-end gap-y-1">
      <span role="status" className={`text-[13px] leading-[18px] ${phase === "waiting" || phase === "error" ? "mr-3" : ""}`}>
        {phase === "waiting" && "Login di jendela yang kebuka di laptop lo"}
        {phase === "error" && "Jendela login cuma bisa dibuka di laptop tempat TrackJob jalan"}
      </span>
      <button type="button" className="btn btn-primary" onClick={() => void open()} disabled={phase === "opening" || phase === "waiting"} aria-label={`Login ke ${LABEL[site]}`}>
        {(phase === "opening" || phase === "waiting") && <Loader2 aria-hidden className="size-3.5 animate-spin" />}
        {short ? "Login" : `Login ke ${LABEL[site]}`}
      </button>
    </div>
  );
}
