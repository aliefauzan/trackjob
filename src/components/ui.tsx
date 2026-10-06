import Link from "next/link";
import type { ReactNode } from "react";
import { STAGE_LABEL, type Stage } from "@/lib/types";

export function Card({ title, action, children, className = "" }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-zinc-100 px-5 py-3">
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
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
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
  return <span className={`badge tabular-nums ${tone}`}>{score}</span>;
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
    <div className="card card-pad h-full transition hover:border-zinc-300">
      <div className="text-xs font-medium tracking-wide text-zinc-500 uppercase">{label}</div>
      <div className="mt-1.5 text-3xl font-semibold tabular-nums text-zinc-900">{value}</div>
      {hint && <div className="mt-1 text-xs text-zinc-500">{hint}</div>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-lg border border-dashed border-zinc-200 px-4 py-8 text-center text-sm text-zinc-500">{children}</div>;
}

export function CompanyLogo({ src, name, size = 36 }: { src: string | null; name: string; size?: number }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-md border border-zinc-100 bg-white object-contain" style={{ width: size, height: size }} />;
  }
  return (
    <div className="flex shrink-0 items-center justify-center rounded-md bg-zinc-100 text-xs font-semibold text-zinc-500" style={{ width: size, height: size }}>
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
