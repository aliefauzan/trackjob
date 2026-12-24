"use client";

import { useState, type ReactNode } from "react";

/** A company logo from another site. Logo links expire and move: then the initials show instead. */
export function LogoImage({ src, size, radius, children }: { src: string; size: number; radius: number; children: ReactNode }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return children;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      onError={() => setFailed(src)}
      // The image can fail before React is listening.
      ref={(el) => {
        if (el?.complete && !el.naturalWidth && !el.naturalHeight) setFailed(src);
      }}
      className="shrink-0 border border-black/[0.06] bg-white object-contain"
      style={{ width: size, height: size, borderRadius: radius }}
    />
  );
}
