import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { BookOpen, Briefcase, CheckSquare, KanbanSquare, LayoutDashboard, MessageSquareText, Settings, UserRound } from "lucide-react";
import { NavLink, TaskWatcher } from "@/components/client";
import "./globals.css";

export const dynamic = "force-dynamic";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "TrackJob",
  description: "Personal job search command center",
};

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/jobs", label: "Discover", icon: Briefcase },
  { href: "/queue", label: "Approval Queue", icon: CheckSquare },
  { href: "/tracker", label: "Tracker", icon: KanbanSquare },
  { href: "/prep", label: "Interview Prep", icon: BookOpen },
  { href: "/answers", label: "Answer Bank", icon: MessageSquareText },
  { href: "/profile", label: "Profile & CV", icon: UserRound },
  { href: "/settings", label: "Settings", icon: Settings },
];

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">
        <div className="flex min-h-screen">
          <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-zinc-200 bg-white px-3 py-4 max-md:hidden">
            <div className="mb-6 flex items-center gap-2 px-2.5">
              <div className="flex size-7 items-center justify-center rounded-lg bg-zinc-900 text-xs font-bold text-white">TJ</div>
              <span className="font-semibold tracking-tight">TrackJob</span>
            </div>
            <nav className="space-y-0.5">
              {NAV.map(({ href, label, icon: Icon }) => (
                <NavLink key={href} href={href}>
                  <Icon className="size-4" />
                  {label}
                </NavLink>
              ))}
            </nav>
            <div className="mt-6 min-h-0 flex-1 overflow-y-auto">
              <TaskWatcher />
            </div>
          </aside>
          <div className="min-w-0 flex-1">
            <nav className="flex gap-1 overflow-x-auto border-b border-zinc-200 bg-white px-3 py-2 md:hidden">
              {NAV.map(({ href, label }) => (
                <NavLink key={href} href={href}>
                  {label}
                </NavLink>
              ))}
            </nav>
            <main className="mx-auto max-w-7xl px-4 py-8 md:px-8">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}
