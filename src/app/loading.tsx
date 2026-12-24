const LINES = [["w-[220px]", "w-[140px]"], ["w-[180px]", "w-[170px]"], ["w-[250px]", "w-[120px]"], ["w-[200px]", "w-[150px]"]];

/** Grey shapes where the title and the list will be. */
export default function Loading() {
  return (
    <div role="status" className="motion-safe:animate-pulse [&_span]:block [&_span]:bg-recessed">
      <p className="sr-only">Lagi muat halaman</p>
      <div aria-hidden>
        <span className="h-[30px] w-[min(340px,80%)] rounded-lg" />
        <span className="mt-2.5 h-4 w-[min(220px,55%)] rounded-full" />
        <div className="card mt-6 divide-y divide-border">
          {[...LINES, ...LINES].map(([title, sub], i) => (
            <div key={i} className="flex h-[73px] items-center gap-3.5 px-5">
              <span className="size-[42px] shrink-0 rounded-[11px]" />
              <div className="min-w-0 flex-1">
                <span className={`h-3.5 max-w-full rounded-full ${title}`} />
                <span className={`mt-2 h-3 max-w-[80%] rounded-full ${sub}`} />
              </div>
              <span className="h-3.5 w-[90px] rounded-full max-sm:hidden!" />
              <span className="h-[34px] w-[130px] rounded-full max-md:w-[70px]" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
