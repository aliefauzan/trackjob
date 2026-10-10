import Link from "next/link";
import type { ReactNode } from "react";

export const LEGAL_CONTACT = "uumaarrrrr22@gmail.com";
export const LEGAL_UPDATED = "October 10, 2026";

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-[#f5f7f4] px-4 py-10 sm:px-6 sm:py-16">
      <article className="mx-auto max-w-2xl rounded-3xl border border-black/[0.07] bg-white p-7 shadow-[0_24px_80px_rgba(23,55,47,0.08)] sm:p-10">
        <Link href="/login" className="flex items-center gap-2.5 text-sm font-semibold text-zinc-900">
          <span className="brand-mark">TJ<span aria-hidden className="brand-dot" /></span>
          TrackJob
        </Link>
        <h1 className="mt-8 text-3xl font-semibold tracking-[-0.035em] text-zinc-950">{title}</h1>
        <p className="mt-2 text-sm text-zinc-500">Last updated {LEGAL_UPDATED}</p>
        <div className="mt-8 space-y-6 text-[15px] leading-7 text-zinc-700 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-zinc-950 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
          {children}
        </div>
        <nav className="mt-10 flex gap-4 border-t border-black/[0.06] pt-6 text-sm text-zinc-500">
          <Link href="/privacy" className="hover:text-zinc-900">Privacy Policy</Link>
          <Link href="/terms" className="hover:text-zinc-900">Terms of Service</Link>
          <Link href="/login" className="ml-auto hover:text-zinc-900">Sign in</Link>
        </nav>
      </article>
    </main>
  );
}
