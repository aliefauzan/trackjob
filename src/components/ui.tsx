import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { STAGE_LABEL, type Stage } from "@/lib/types";

export function Card({ title, action, children, className = "" }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <div className="flex min-h-13 items-center justify-between gap-3 border-b border-black/[0.055] px-5 py-3 sm:px-6">
          <h2 className="h-section">{title}</h2>
          {action}
        </div>
      )}
      <div className="card-pad">{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-header mb-7 flex flex-wrap items-end justify-between gap-5 lg:mb-8">
      <div className="min-w-0">
        <h1 className="text-[1.75rem] leading-[1.08] font-semibold tracking-[-0.035em] text-zinc-950 sm:text-[2rem]">{title}</h1>
        {subtitle && <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{actions}</div>}
    </div>
  );
}

export function ScoreBadge({ score }: { score: number | null }) {
  if (score == null) return <span className="badge bg-zinc-100 text-zinc-500">—</span>;
  const tone =
    score >= 80
      ? "bg-emerald-100 text-emerald-800"
      : score >= 65
        ? "bg-lime-100 text-lime-800"
        : score >= 50
          ? "bg-amber-100 text-amber-800"
          : "bg-zinc-100 text-zinc-600";
  return <span className={`badge min-w-8 justify-center py-1 font-semibold tabular-nums ${tone}`} title={`${score}/100 match score`}>{score}</span>;
}

const STAGE_TONE: Partial<Record<Stage, string>> = {
  new: "bg-zinc-100 text-zinc-700",
  shortlisted: "bg-sky-100 text-sky-800",
  ready: "bg-violet-100 text-violet-800",
  applied: "bg-blue-100 text-blue-800",
  screening: "bg-cyan-100 text-cyan-800",
  assessment: "bg-teal-100 text-teal-800",
  interview_hr: "bg-amber-100 text-amber-800",
  interview_user: "bg-orange-100 text-orange-800",
  interview_final: "bg-pink-100 text-pink-800",
  offer: "bg-emerald-100 text-emerald-800",
  accepted: "bg-emerald-600 text-white",
  rejected: "bg-red-100 text-red-700",
  withdrawn: "bg-zinc-200 text-zinc-600",
  skipped: "bg-zinc-100 text-zinc-500",
};

export function StageBadge({ stage }: { stage: Stage }) {
  return <span className={`badge ${STAGE_TONE[stage] ?? "bg-zinc-100"}`}>{STAGE_LABEL[stage]}</span>;
}

export function Stat({ label, value, hint, href }: { label: string; value: ReactNode; hint?: ReactNode; href?: string }) {
  const body = (
    <article className="card group h-full overflow-hidden p-4 transition duration-200 hover:-translate-y-0.5 hover:border-emerald-900/15 hover:shadow-[0_14px_38px_rgba(23,32,29,0.075)] sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="text-[11px] font-semibold tracking-[0.08em] text-zinc-500 uppercase">{label}</div>
        {href && <ArrowUpRight className="size-3.5 text-zinc-300 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-emerald-700" />}
      </div>
      <div className="mt-4 text-4xl leading-none font-semibold tracking-[-0.04em] tabular-nums text-zinc-950">{value}</div>
      {hint && <div className="mt-2 text-xs leading-5 text-zinc-500">{hint}</div>}
      <div className="mt-4 h-0.5 w-8 rounded-full bg-emerald-700/65 transition-all duration-300 group-hover:w-14" />
    </article>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-zinc-300/80 bg-zinc-50/60 px-5 py-10 text-center text-sm leading-6 text-zinc-500">{children}</div>;
}

export function CompanyLogo({ src, name, size = 36 }: { src: string | null; name: string; size?: number }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt={`${name} logo`} width={size} height={size} className="shrink-0 rounded-xl border border-black/[0.055] bg-white object-contain shadow-xs" style={{ width: size, height: size }} />;
  }
  return (
    <div className="flex shrink-0 items-center justify-center rounded-xl border border-black/[0.04] bg-gradient-to-br from-zinc-50 to-zinc-100 text-xs font-semibold text-zinc-500" style={{ width: size, height: size }} aria-label={`${name} initials`}>
      {name.slice(0, 2).toUpperCase()}
    </div>
  );
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const t = new Date(iso.includes("T") || iso.length <= 10 ? iso : iso.replace(" ", "T") + "Z").getTime();
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 0) {
    const f = -s;
    if (f < 3600) return `in ${Math.round(f / 60)}m`;
    if (f < 86400) return `in ${Math.round(f / 3600)}h`;
    return `in ${Math.round(f / 86400)}d`;
  }
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)}d ago`;
  return new Date(t).toLocaleDateString();
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.includes("T") ? iso : iso.replace(" ", "T") + "Z");
  return d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
