import type { Metadata } from "next";
import { BookOpen, History, LayoutList, LogOut, MessageSquareText, MoreHorizontal, Search, Send, Settings, Sun, UserRound, Workflow } from "lucide-react";
import { Geist_Mono, Inter } from "next/font/google";
import Link from "next/link";
import { NavLink, TaskWatcher, TopbarTitle } from "@/components/client";
import { getCurrentUser } from "@/lib/auth";
import * as repo from "@/lib/repo";
import { bestMatches } from "@/lib/best-matches";
import { activeRun } from "@/lib/hunt/store";
import { ACTIVE_STAGES } from "@/lib/types";
import "./globals.css";
import { ListMemory } from "@/components/list-memory";

export const dynamic = "force-dynamic";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "TrackJob", template: "%s · TrackJob" },
  description: "Find jobs, apply with a tailored CV, and track every application in one place",
};

// The job search, in the order you do it.
const FLOW = [
  { href: "/hunt", step: 1, label: "Hunt", short: "Hunt", icon: Workflow },
  { href: "/jobs", step: 2, label: "Find jobs", short: "Find", icon: Search },
  { href: "/queue", step: 3, label: "Apply", short: "Apply", icon: Send },
  { href: "/tracker", step: 4, label: "Track", short: "Track", icon: LayoutList },
];

/** True while a hunt run is active. A database error only hides the dot; it never breaks the layout. */
async function huntRunning(): Promise<boolean> {
  try {
    return (await activeRun()) != null;
  } catch {
    return false;
  }
}

const TOOLKIT = [
  { href: "/prep", label: "Interview prep", icon: BookOpen },
  { href: "/answers", label: "Answer bank", icon: MessageSquareText },
  { href: "/profile", label: "Profile & CV", icon: UserRound },
];

const SYSTEM = [
  { href: "/activity", label: "Activity", icon: History },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await getCurrentUser();
  if (!user) {
    return (
      <html lang="en" className={`${inter.variable} ${geistMono.variable} h-full antialiased`}>
        <body className="min-h-full font-sans">{children}</body>
      </html>
    );
  }

  const [counts, hunting] = await Promise.all([repo.stageCounts(), huntRunning()]);
  const flowCount: Record<string, number> = {
    "/jobs": (await bestMatches()).jobs.length,
    "/queue": counts.ready,
    "/tracker": ACTIVE_STAGES.reduce((n, s) => n + counts[s], 0),
  };
  const email = "email" in user && user.email ? user.email : null;

  return (
    <html lang="en" className={`${inter.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">
        <a href="#main-content" className="skip-link">Skip to content</a>

        {/* Sidebar (desktop): sits on the page background, no border */}
        <aside className="app-sidebar" aria-label="Main navigation">
          <Link href="/" className="flex items-center gap-2 px-4 pt-4 pb-3" aria-label="TrackJob home">
            <span className="brand-mark">TJ</span>
            <span className="text-[14px] font-semibold">TrackJob</span>
          </Link>

          <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-2">
            <div>
              <div className="px-2 pb-1.5 text-[12px] text-muted-foreground">Overview</div>
              <NavLink href="/">
                <Sun className="size-4" strokeWidth={1.75} />
                Today
              </NavLink>
            </div>
            <div>
              <div className="px-2 pb-1.5 text-[12px] text-muted-foreground">Job search</div>
              {FLOW.map(({ href, label, icon: Icon }) => (
                <NavLink key={href} href={href} count={flowCount[href]} live={href === "/hunt" && hunting}>
                  <Icon className="size-4" strokeWidth={1.75} />
                  {label}
                </NavLink>
              ))}
            </div>
            <div>
              <div className="px-2 pb-1.5 text-[12px] text-muted-foreground">Toolkit</div>
              {TOOLKIT.map(({ href, label, icon: Icon }) => (
                <NavLink key={href} href={href}>
                  <Icon className="size-4" strokeWidth={1.75} />
                  {label}
                </NavLink>
              ))}
            </div>
            <div>
              <div className="px-2 pb-1.5 text-[12px] text-muted-foreground">System</div>
              {SYSTEM.map(({ href, label, icon: Icon }) => (
                <NavLink key={href} href={href}>
                  <Icon className="size-4" strokeWidth={1.75} />
                  {label}
                </NavLink>
              ))}
            </div>
          </nav>

          <div className="mx-2 border-t border-border px-2 py-3">
            <p className="truncate text-[12px] text-muted-foreground" title={email ?? undefined}>{email ?? " "}</p>
          </div>
        </aside>

        <div className="app-inset">
          <header className="app-topbar">
            <Link href="/" className="lg:hidden" aria-label="TrackJob home"><span className="brand-mark">TJ</span></Link>
            <TopbarTitle />
            <form action="/auth/sign-out" method="post" className="hidden lg:block">
              <button className="btn btn-ghost size-8 px-0" aria-label="Sign out" title="Sign out">
                <LogOut className="size-4" />
              </button>
            </form>
            <details className="more-menu relative lg:hidden">
              <summary className="btn btn-ghost size-10 cursor-pointer list-none px-0 md:size-8" aria-label="More">
                <MoreHorizontal className="size-4" />
              </summary>
              <nav className="card absolute top-12 right-0 z-50 md:top-10 w-56 p-1 shadow-[0_0_0_1px_var(--border),0_8px_24px_rgb(0_0_0/0.12)]" aria-label="More">
                {[...TOOLKIT, ...SYSTEM].map(({ href, label, icon: Icon }) => (
                  <NavLink key={href} href={href} variant="menu">
                    <Icon className="size-4" strokeWidth={1.75} />
                    {label}
                  </NavLink>
                ))}
                <form action="/auth/sign-out" method="post" className="mt-1 border-t border-border pt-1">
                  <button className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-[14px] text-foreground hover:bg-hover">
                    <LogOut className="size-4" /> Sign out
                  </button>
                </form>
              </nav>
            </details>
          </header>

          <ListMemory />
          <main id="main-content" className="mx-auto w-full max-w-6xl px-4 pt-6 pb-28 sm:px-6 lg:pb-10">
            {children}
          </main>
        </div>

        {/* Mobile tab bar */}
        <nav className="mobile-tabbar" aria-label="Main navigation">
          <NavLink href="/" variant="tab">
            <Sun className="size-[22px]" strokeWidth={1.8} />
            <span>Today</span>
          </NavLink>
          {FLOW.map(({ href, short, icon: Icon }) => (
            <NavLink key={href} href={href} variant="tab" live={href === "/hunt" && hunting}>
              <Icon className="size-[22px]" strokeWidth={1.8} />
              <span>{short}</span>
            </NavLink>
          ))}
        </nav>

        <div className="pointer-events-none fixed right-4 bottom-24 z-50 w-[min(22rem,calc(100vw-2rem))] lg:right-6 lg:bottom-6">
          <div className="pointer-events-auto">
            <TaskWatcher />
          </div>
        </div>
      </body>
    </html>
  );
}
