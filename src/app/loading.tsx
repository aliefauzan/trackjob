export default function Loading() {
  return (
    <div className="animate-pulse" aria-label="Loading page">
      <div className="mb-8 space-y-3">
        <div className="h-8 w-48 rounded-lg bg-zinc-200/75" />
        <div className="h-4 w-full max-w-xl rounded bg-zinc-200/55" />
      </div>
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-36 rounded-2xl bg-white/75 ring-1 ring-black/[0.04]" />)}
      </div>
      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="h-96 rounded-2xl bg-white/75 ring-1 ring-black/[0.04] xl:col-span-2" />
        <div className="h-72 rounded-2xl bg-white/75 ring-1 ring-black/[0.04]" />
      </div>
    </div>
  );
}
