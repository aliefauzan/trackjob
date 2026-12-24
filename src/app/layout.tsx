import type { Metadata, Viewport } from "next";
import { BookOpen, ChartNoAxesColumn, House, Menu, Search, Send, SlidersHorizontal, UserRound } from "lucide-react";
import { Geist } from "next/font/google";
import Link from "next/link";
import { NavLink, TaskWatcher } from "@/components/client";
import { ListMemory } from "@/components/list-memory";
import { getCurrentUser } from "@/lib/auth";
import { bestMatches } from "@/lib/best-matches";
import { activeRun } from "@/lib/hunt/store";
import * as repo from "@/lib/repo";
import { latestApplyRuns } from "@/lib/apply-runs";
import { todayTasks } from "@/lib/today";
import { ACTIVE_STAGES } from "@/lib/types";
import "./globals.css";

export const dynamic = "force-dynamic";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "TrackJob", template: "%s · TrackJob" },
  description: "Cari loker, lamar pakai CV yang pas, dan pantau semua lamaran di satu tempat",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#e6dcfd" };

const MAIN = [
  { href: "/", label: "Hari ini", icon: House },
  { href: "/jobs", label: "Loker", icon: Search },
  { href: "/lamaran", label: "Lamaran", icon: Send },
];

const MORE = [
  { href: "/prep", label: "Persiapan interview", icon: BookOpen },
  { href: "/analitik", label: "Analitik", icon: ChartNoAxesColumn },
  { href: "/profile", label: "Profil dan CV", icon: UserRound },
  { href: "/settings", label: "Pengaturan", icon: SlidersHorizontal },
];

/** True while a search is active. A database error only hides the dot; it never breaks the layout. */
async function huntRunning(): Promise<boolean> {
  try {
    return (await activeRun()) != null;
  } catch {
    return false;
  }
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <html lang="id" className={`${geist.variable} h-full antialiased`}>
        <body className="app-plain font-sans">{children}</body>
      </html>
    );
  }

  const [open, matches, hunting] = await Promise.all([repo.listJobs({ stages: ["ready", ...ACTIVE_STAGES], limit: 2000 }), bestMatches(), huntRunning()]);
  const runs = await latestApplyRuns(open.filter((j) => j.stage === "ready").map((j) => j.id));
  const count: Record<string, number> = { "/": todayTasks(open, runs).length, "/jobs": matches.jobs.length, "/lamaran": open.length };

  return (
    <html lang="id" className={`${geist.variable} h-full antialiased`}>
      <body className="app min-h-full font-sans">
        <a href="#main-content" className="skip-link">Langsung ke isi</a>

        <aside className="app-sidebar" aria-label="Menu utama">
          <Link href="/" className="px-2.5 pb-7 text-[15px] leading-[21px] font-semibold">TrackJob</Link>
          <nav className="space-y-0.5" aria-label="Utama">
            {MAIN.map(({ href, label, icon: Icon }) => (
              <NavLink key={href} href={href} count={count[href]} live={href === "/jobs" && hunting}>
                <Icon aria-hidden className="size-[17px]" strokeWidth={1.8} />
                {label}
              </NavLink>
            ))}
          </nav>
          <p className="px-2.5 pt-6 pb-1.5 text-[12px] leading-4 text-muted-foreground" id="menu-lainnya">Lainnya</p>
          <nav className="space-y-0.5" aria-labelledby="menu-lainnya">
            {MORE.map(({ href, label, icon: Icon }) => (
              <NavLink key={href} href={href}>
                <Icon aria-hidden className="size-[17px]" strokeWidth={1.8} />
                {label}
              </NavLink>
            ))}
          </nav>
        </aside>

        <div className="app-inset">
          <ListMemory />
          <main id="main-content" className="mx-auto w-full max-w-[74rem]">{children}</main>
        </div>

        <nav className="mobile-tabbar" aria-label="Menu utama">
          {MAIN.map(({ href, label, icon: Icon }) => (
            <NavLink key={href} href={href} variant="tab" live={href === "/jobs" && hunting}>
              <Icon aria-hidden className="size-[21px]" strokeWidth={1.8} />
              {label}
            </NavLink>
          ))}
          <NavLink href="/menu" variant="tab">
            <Menu aria-hidden className="size-[21px]" strokeWidth={1.8} />
            Lainnya
          </NavLink>
        </nav>

        {/* Task cards: over the bottom of the page on a phone, in the empty part of the sidebar on a laptop. */}
        <div className="pointer-events-none fixed right-4 bottom-24 print:hidden z-50 w-[min(22rem,calc(100vw-2rem))] lg:right-auto lg:bottom-3 lg:left-3 lg:w-50">
          <div className="pointer-events-auto">
            <TaskWatcher />
          </div>
        </div>
      </body>
    </html>
  );
}
