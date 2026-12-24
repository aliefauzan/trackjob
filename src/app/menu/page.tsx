import { BookOpen, ChartNoAxesColumn, ChevronRight, Clock, FileText, Lock, MessageSquareText, SlidersHorizontal, UserRound, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { PageHead } from "@/components/ui";

export const metadata = { title: "Lainnya" };

const GROUPS: { href: string; label: string; icon: LucideIcon }[][] = [
  [
    { href: "/prep", label: "Persiapan interview", icon: BookOpen },
    { href: "/analitik", label: "Analitik", icon: ChartNoAxesColumn },
  ],
  [
    { href: "/profile", label: "CV lo", icon: FileText },
    { href: "/profile/data", label: "Data diri", icon: UserRound },
    { href: "/answers", label: "Jawaban form", icon: MessageSquareText },
  ],
  [
    { href: "/settings", label: "Pengaturan", icon: SlidersHorizontal },
    { href: "/activity", label: "Aktivitas", icon: Clock },
    { href: "/privacy", label: "Privasi", icon: Lock },
  ],
];

/** The fourth tab on a phone. On a laptop the sidebar has these links. */
export default function MenuPage() {
  return (
    <div className="max-w-xl">
      <PageHead title="Lainnya" />
      <div className="space-y-4">
        {GROUPS.map((links) => (
          <ul key={links[0].href} className="card divide-y divide-border px-[18px] py-1">
            {links.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link href={href} className="flex h-[58px] items-center gap-3.5 text-[16px] font-medium">
                  <Icon aria-hidden className="size-5" strokeWidth={1.8} />
                  <span className="flex-1">{label}</span>
                  <ChevronRight aria-hidden className="size-4 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        ))}
        <form action="/auth/sign-out" method="post">
          <button className="btn btn-lg w-full">Keluar</button>
        </form>
      </div>
    </div>
  );
}
