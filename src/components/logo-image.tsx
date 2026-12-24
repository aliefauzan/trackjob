"use client";

import { useState, type ReactNode } from "react";

/**
 * A company logo from another site, over the initials (`children`). Such a site can be slow, or drop the picture:
 * the initials stay until the logo is really there.
 */
export function LogoImage({ src, size, radius, children }: { src: string; size: number; radius: number; children: ReactNode }) {
  const [state, setState] = useState<{ src: string; ok: boolean } | null>(null);
  const seen = state?.src === src ? state : null;
  if (seen && !seen.ok) return children;
  return (
    <span className="relative block shrink-0" style={{ width: size, height: size }}>
      {!seen && children}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        // A list has a hundred of these: load what is on screen, and never let one slow site hold up the page.
        loading="lazy"
        decoding="async"
        // The other site does not need to know which page of yours shows its picture.
        referrerPolicy="no-referrer"
        onLoad={() => setState({ src, ok: true })}
        onError={() => setState({ src, ok: false })}
        // The image can be ready, or have failed, before React is listening.
        ref={(el) => {
          if (el?.complete && state?.src !== src) setState({ src, ok: el.naturalWidth > 0 || el.naturalHeight > 0 });
        }}
        className={`absolute inset-0 object-contain ${seen ? "border border-black/[0.06] bg-white" : ""}`}
        style={{ width: size, height: size, borderRadius: radius }}
      />
    </span>
  );
}
