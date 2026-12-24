"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { hrefFromHash, SECTIONS, type SectionKey } from "./sections";

/** /settings on a phone: the sections as a list. Laptops show the first section instead. */
export function SectionList({ hints }: { hints: Record<SectionKey, string> }) {
  return (
    <ul className="card divide-y divide-border px-[18px] py-1">
      {SECTIONS.map(({ key, label }) => (
        <li key={key}>
          <Link href={`/settings?tab=${key}`} className="flex min-h-[70px] items-center gap-3 py-3">
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] leading-[22px] font-semibold">{label}</span>
              <span className="block text-[14px] leading-5 text-muted-foreground">{hints[key]}</span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** /settings#sources and /settings#accounts, from before the tabs had addresses. */
export function OldHashLinks() {
  const router = useRouter();
  useEffect(() => {
    const to = hrefFromHash(location.hash);
    if (to) router.replace(to);
  }, [router]);
  return null;
}
