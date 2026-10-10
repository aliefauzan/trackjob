"use client";

import { RefreshCw } from "lucide-react";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="mx-auto flex min-h-[60dvh] max-w-xl items-center justify-center">
      <section className="card w-full p-8 text-center sm:p-12">
        <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-red-50 text-red-700">
          <RefreshCw className="size-5" />
        </div>
        <h1 className="mt-6 text-2xl font-semibold tracking-[-0.03em] text-zinc-950">This page could not load</h1>
        <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-zinc-500">The server may be restarting or the local database may be busy. Try the request again.</p>
        <button type="button" className="btn btn-primary mt-6" onClick={reset}><RefreshCw className="size-3.5" /> Try again</button>
      </section>
    </div>
  );
}
