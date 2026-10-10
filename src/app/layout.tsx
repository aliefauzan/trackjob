import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { BookOpen, Briefcase, CheckSquare, KanbanSquare, LayoutDashboard, LogOut, Menu, MessageSquareText, Settings, UserRound } from "lucide-react";
import Link from "next/link";
import { NavLink, TaskWatcher } from "@/components/client";
import { getCurrentUser } from "@/lib/auth";
import "./globals.css";

export const dynamic = "force-dynamic";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "TrackJob", template: "%s · TrackJob" },
  description: "Global job search workspace for finding, tailoring, and tracking applications",
};

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/jobs", label: "Discover", icon: Briefcase },
  { href: "/queue", label: "Queue", icon: CheckSquare },
  { href: "/tracker", label: "Tracker", icon: KanbanSquare },
  { href: "/prep", label: "Prep", icon: BookOpen },
  { href: "/answers", label: "Answer Bank", icon: MessageSquareText },
  { href: "/profile", label: "Profile & CV", icon: UserRound },
  { href: "/settings", label: "Settings", icon: Settings },
];

const MOBILE_NAV = NAV.filter(({ href }) => ["/", "/jobs", "/queue", "/tracker", "/settings"].includes(href));

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await getCurrentUser();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">
        {!user ? children : <>
        <a href="#main-content" className="skip-link">Skip to content</a>
        <div className="min-h-screen">
          <header className="app-header">
            <div className="mx-auto flex h-16 max-w-[96rem] items-center gap-5 px-4 sm:px-6 lg:px-8">
              <Link href="/" className="group flex shrink-0 items-center gap-2.5" aria-label="TrackJob dashboard">
                <span className="brand-mark">TJ<span aria-hidden className="brand-dot" /></span>
                <span className="hidden text-[15px] font-semibold tracking-[-0.02em] text-zinc-900 sm:block">TrackJob</span>
              </Link>

              <nav className="hidden min-w-0 flex-1 items-center gap-0.5 lg:flex" aria-label="Main navigation">
                {NAV.slice(0, 6).map(({ href, label, icon: Icon }) => (
                  <NavLink key={href} href={href} variant="top">
                    <Icon className="size-4" strokeWidth={1.8} />
                    {label}
                  </NavLink>
                ))}
              </nav>

              <nav className="ml-auto hidden items-center gap-0.5 lg:flex" aria-label="Account and settings">
                {NAV.slice(6).map(({ href, label, icon: Icon }) => (
                  <NavLink key={href} href={href} variant="top">
                    <Icon className="size-4" strokeWidth={1.8} />
                    <span className="xl:inline">{label}</span>
                  </NavLink>
                ))}
                <form action="/auth/sign-out" method="post" className="ml-1">
                  <button className="btn btn-ghost size-9 px-0" title={`Sign out${"email" in user && user.email ? ` (${user.email})` : ""}`} aria-label="Sign out">
                    <LogOut className="size-4" />
                  </button>
                </form>
              </nav>

              <details className="mobile-menu group relative ml-auto lg:hidden">
                <summary className="btn size-9 cursor-pointer list-none px-0" aria-label="Open navigation menu">
                  <Menu className="size-4" />
                </summary>
                <nav className="absolute top-11 right-0 z-50 w-64 rounded-2xl border border-black/5 bg-white p-2 shadow-[0_18px_60px_rgba(23,32,29,0.16)]" aria-label="Mobile navigation menu">
                  <div className="px-2.5 pt-1 pb-2 text-[11px] font-semibold tracking-[0.14em] text-zinc-400 uppercase">Navigate</div>
                  {NAV.map(({ href, label, icon: Icon }) => (
                    <NavLink key={href} href={href} variant="menu">
                      <Icon className="size-4" strokeWidth={1.8} />
                      {label}
                    </NavLink>
                  ))}
                  <form action="/auth/sign-out" method="post" className="mt-1 border-t border-zinc-100 pt-1">
                    <button className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950">
                      <LogOut className="size-4" /> Sign out
                    </button>
                  </form>
                </nav>
              </details>
            </div>
          </header>

          <main id="main-content" className="mx-auto max-w-[96rem] px-4 pt-7 pb-28 sm:px-6 lg:px-8 lg:pt-9 lg:pb-12">
            {children}
          </main>

          <nav className="mobile-bottom-nav lg:hidden" aria-label="Primary mobile navigation">
            {MOBILE_NAV.map(({ href, label, icon: Icon }) => (
              <NavLink key={href} href={href} variant="bottom">
                <Icon className="size-[18px]" strokeWidth={1.8} />
                <span>{label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="pointer-events-none fixed right-4 bottom-24 z-50 w-[min(22rem,calc(100vw-2rem))] lg:right-6 lg:bottom-6">
            <div className="pointer-events-auto">
              <TaskWatcher />
            </div>
          </div>
        </div>
        </>}
      </body>
    </html>
  );
}
