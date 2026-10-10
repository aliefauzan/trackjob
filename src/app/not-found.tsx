import Link from "next/link";
import { ArrowLeft, Search } from "lucide-react";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-xl items-center justify-center">
      <section className="card w-full p-8 text-center sm:p-12">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800">
          <Search className="size-5" />
        </div>
        <p className="mt-6 font-mono text-xs tracking-[0.15em] text-zinc-400 uppercase">404 · Not found</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-[-0.03em] text-zinc-950">This page is no longer here</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-zinc-500">The job may have been deleted, or the link may be outdated.</p>
        <Link href="/" className="btn btn-primary mt-6"><ArrowLeft className="size-3.5" /> Back to dashboard</Link>
      </section>
    </div>
  );
}
