import { ChevronLeft } from "lucide-react";
import Link from "next/link";

/** Way back to the phone's "Lainnya" tab. A laptop has the sidebar instead. */
export function MenuBack() {
  return (
    <Link href="/menu" className="mb-1 inline-flex min-h-10 items-center gap-1.5 text-[14px] font-medium text-[#45413f] lg:hidden">
      <ChevronLeft aria-hidden className="size-3.5" strokeWidth={2.2} />
      Lainnya
    </Link>
  );
}
