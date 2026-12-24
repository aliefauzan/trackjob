import { Check } from "lucide-react";
import Link from "next/link";
import { PageHead } from "@/components/ui";
import type { SetupStep } from "@/lib/onboarding";
import { setupCopy } from "@/lib/setup-copy";

/** Hari ini before TrackJob can do anything: the required setup steps, one at a time. */
export function FirstRun({ steps, hunting }: { steps: SetupStep[]; hunting: boolean }) {
  const left = steps.filter((s) => !s.done).length;
  const current = steps.findIndex((s) => !s.done);
  const beforeSearch = steps.filter((s) => s.forSearch && !s.done).length;
  return (
    <>
      <PageHead
        title="Mulai dari sini"
        sub={
          hunting ? "TrackJob lagi nyari loker. Sambil nunggu, lengkapin ini"
          : beforeSearch ? `${beforeSearch} langkah lagi, lalu TrackJob bisa cari loker buat lo`
          : `Lo udah bisa cari loker. ${left} langkah sisanya bikin form keisi sendiri`
        }
        actions={beforeSearch ? undefined : <Link href="/hunt" className="btn btn-glow">{hunting ? "Lihat pencarian" : "Cari loker baru"}</Link>}
      />
      <ol className="card px-5 lg:px-6">
        {steps.map((step, i) => {
          const copy = setupCopy(step);
          const now = i === current;
          return (
            <li key={step.label} aria-current={now ? "step" : undefined} className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-border py-[18px] first:border-t-0">
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-full text-[15px] font-semibold ${step.done ? "bg-tone-green text-success" : now ? "bg-foreground text-white" : "bg-recessed text-muted-foreground"}`}>
                {step.done ? <Check aria-hidden className="size-4" strokeWidth={2.4} /> : i + 1}
                {step.done && <span className="sr-only">Beres</span>}
              </span>
              <div className="min-w-0 flex-1 basis-[13rem]">
                <h2 className="text-[17px] leading-6 font-semibold tracking-[-0.01em]">
                  {step.done || now ? copy.title : <Link href={step.href} className="hover:underline">{copy.title}</Link>}
                </h2>
                {copy.sub && <p className="text-[14px] leading-5 text-muted-foreground">{copy.sub}</p>}
              </div>
              {now && <Link href={step.href} className="btn btn-primary max-md:w-full">{copy.button}</Link>}
            </li>
          );
        })}
      </ol>
    </>
  );
}
