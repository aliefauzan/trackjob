import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronRight, ChevronsUpDown, Info } from "lucide-react";
import type { ReactNode } from "react";
import { STAGE_LABEL, type Stage } from "@/lib/types";

export function Card({ title, action, children, className = "", flush = false }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <div className="card-head">
          <h2 className="h-section">{title}</h2>
          {action}
        </div>
      )}
      <div className={flush ? "" : "card-pad"}>{children}</div>
    </section>
  );
}

/** Section heading with its table/list card underneath (Shoo layout). */
export function Panel({ title, count, hint, action, children, id }: { title: ReactNode; count?: number; hint?: ReactNode; action?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section aria-labelledby={id}>
      <div className="mb-2.5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id={id} className="h-section">
            {title}
            {count != null && <span className="ml-1.5 font-mono text-[13px] font-normal text-muted-foreground tabular-nums">{count}</span>}
          </h2>
          {hint && <p className="mt-0.5 text-[12.5px] leading-4 text-muted-foreground">{hint}</p>}
        </div>
        {action}
      </div>
      <div className="card overflow-hidden">{children}</div>
    </section>
  );
}

/** Kept for older call sites: a heading above a block. */
export function SectionTitle({ children, count, action, hint }: { children: ReactNode; count?: number; action?: ReactNode; hint?: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-end justify-between gap-3">
      <div>
        <h2 className="h-section">
          {children}
          {count != null && <span className="ml-1.5 font-mono text-[13px] font-normal text-muted-foreground">{count}</span>}
        </h2>
        {hint && <p className="text-[12.5px] text-muted-foreground">{hint}</p>}
      </div>
      {action}
    </div>
  );
}

/**
 * Page intro: the page title lives in the top bar, so the page opens with one
 * sentence on what it is for (info icon), an optional note, and its actions.
 */
export function PageHeader({ title, subtitle, actions, note }: { title: string; subtitle?: ReactNode; actions?: ReactNode; note?: ReactNode; crumb?: ReactNode; step?: unknown }) {
  return (
    <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
      <h2 className="sr-only">{title}</h2>
      {subtitle ? (
        <div className="flex max-w-3xl min-w-[min(100%,18rem)] flex-1 basis-80 gap-2.5">
          <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div className="flex flex-col gap-1">
            <p className="text-[14px] leading-5 text-foreground">{subtitle}</p>
            {note && <p className="text-[12.5px] leading-4 text-muted-foreground">{note}</p>}
          </div>
        </div>
      ) : (
        <div className="flex-1" />
      )}
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function ScoreBadge({ score }: { score: number | null }) {
  if (score == null) return null;
  const dot = score >= 80 ? "bg-success" : score >= 65 ? "bg-primary" : score >= 50 ? "bg-warning" : "bg-muted-foreground";
  return (
    <span className="badge" title={`${score}/100 match score`}>
      <span aria-hidden className={`dot ${dot}`} />
      <span className="font-mono tabular-nums">{score}%</span>
    </span>
  );
}

// Status badges are outlined with a coloured dot: grey = not started / closed,
// violet = not sent, blue = waiting, amber = in progress, green = offer, red = rejected.
export const STAGE_DOT: Record<Stage, string> = {
  new: "bg-muted-foreground",
  shortlisted: "bg-muted-foreground",
  ready: "bg-violet-500",
  applied: "bg-primary",
  screening: "bg-warning",
  assessment: "bg-warning",
  interview_hr: "bg-warning",
  interview_user: "bg-warning",
  interview_final: "bg-warning",
  offer: "bg-success",
  accepted: "bg-success",
  rejected: "bg-destructive",
  withdrawn: "bg-muted-foreground",
  skipped: "bg-muted-foreground",
};
/** @deprecated kept so older imports compile; badges are outline + dot now. */
export const STAGE_TONE = STAGE_DOT;

/** Plain-language status shown to the user. */
export const STATUS_TEXT: Record<Stage, string> = STAGE_LABEL;

export function StageBadge({ stage }: { stage: Stage }) {
  return (
    <span className="badge">
      <span aria-hidden className={`dot ${STAGE_DOT[stage]}`} />
      {STATUS_TEXT[stage]}
    </span>
  );
}

export function Stat({ label, value, hint, href }: { label: string; value: ReactNode; hint?: ReactNode; href?: string }) {
  const body = (
    <article className="card h-full px-4 py-4">
      <div className="text-[13px] text-foreground">{label}</div>
      <div className="mt-1.5 font-mono text-[28px] leading-8 tabular-nums">{value}</div>
      {hint && <div className="mt-1.5 text-[12.5px] text-muted-foreground">{hint}</div>}
    </article>
  );
  return href ? <Link href={href} className="block rounded-lg transition-shadow hover:[&>article]:shadow-[0_0_0_1px_rgb(0_0_0/0.14)]">{body}</Link> : body;
}

export function Empty({ children, title }: { children: ReactNode; title?: ReactNode }) {
  return (
    <div className="card px-6 py-10 text-center">
      {title && <div className="text-[15px] font-semibold text-foreground">{title}</div>}
      <div className={`mx-auto max-w-md text-sm leading-6 text-muted-foreground ${title ? "mt-1" : ""}`}>{children}</div>
    </div>
  );
}

export function CompanyLogo({ src, name, size = 36 }: { src: string | null; name: string; size?: number }) {
  const radius = 6;
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size} height={size} className="shrink-0 border border-black/[0.06] bg-white object-contain" style={{ width: size, height: size, borderRadius: radius }} />;
  }
  const initials = name.replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || name.slice(0, 2).toUpperCase();
  return (
    <div aria-hidden className="flex shrink-0 items-center justify-center border border-border bg-muted font-semibold text-muted-foreground" style={{ width: size, height: size, borderRadius: radius, fontSize: Math.max(10, size * 0.32) }}>
      {initials}
    </div>
  );
}

/** A tappable row inside a grouped list. */
export function ListRow({ href, children, chevron = true }: { href: string; children: ReactNode; chevron?: boolean }) {
  return (
    <Link href={href} className="row-link flex items-center gap-3 px-4 py-3 sm:px-5">
      {children}
      {chevron && <ChevronRight aria-hidden className="size-4 shrink-0 text-[#b3b3b3]" />}
    </Link>
  );
}

export function toDate(iso: string): Date {
  return new Date(iso.includes("T") || iso.length <= 10 ? iso : iso.replace(" ", "T") + "Z");
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const t = toDate(iso).getTime();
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
  return toDate(iso).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = toDate(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

/** True when only the day is known (stored as midnight UTC), not the time. */
export function isDateOnly(iso: string | null | undefined): boolean {
  return !!iso && toDate(iso).getTime() % 86_400_000 === 0;
}

/** "17s ago", "5m ago", "2h ago", "4d ago", "3 mo ago", "5 yr ago": how old a posting is. */
/** Calendar days between a date and now (local time), so "Nov 30" is "2d ago" on Dec 2 at any hour. */
export function calendarDays(iso: string, now: number = Date.now()): number {
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  return Math.max(0, Math.round((startOf(new Date(now)) - startOf(toDate(iso))) / 86_400_000));
}

export function ageLabel(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "—";
  const seconds = Math.max(0, Math.floor((now - toDate(iso).getTime()) / 1000));
  if (isDateOnly(iso)) {
    // Day-only dates: count calendar days, never "8h ago" for a posting from some time today.
    const days = calendarDays(iso, now);
    if (days < 1) return "today";
    if (days < 30) return `${days}d ago`;
  }
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)}m ago`;
  const hours = Math.floor(seconds / 3_600);
  if (hours < 24) return `${hours}h ago`;
  // Past a day, count calendar days so the label agrees with the date shown next to it.
  const days = Math.max(1, calendarDays(iso, now));
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)} mo ago`;
  return `${Math.floor(days / 365)} yr ago`;
}

/** "Today 17:41", "Yesterday 09:12", or "20 Nov" when only the day is known or it is older. */
export function fmtPosted(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = toDate(iso);
  if (isDateOnly(iso)) return fmtDate(iso);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dayDiff = Math.round((startOf(new Date()) - startOf(d)) / 86_400_000);
  // Day only: the "N ago" line below it already gives the recency, and a time crowds the column.
  if (dayDiff === 0) return "Today";
  if (dayDiff === 1) return "Yesterday";
  return fmtDate(iso);
}

export function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  return calendarDays(iso);
}

/** "Today 10:04", "Tomorrow 10:04", "Fri 21 Nov", "2 days overdue" with an urgency tone. */
export function due(iso: string | null | undefined): { text: string; tone: "overdue" | "soon" | "later" } | null {
  if (!iso) return null;
  const d = toDate(iso);
  const now = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dayDiff = Math.round((startOf(d) - startOf(now)) / 86_400_000);
  const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (d.getTime() < now.getTime()) {
    const late = Math.max(0, -dayDiff);
    return { text: late === 0 ? `Overdue · was ${time}` : `${late} day${late === 1 ? "" : "s"} overdue`, tone: "overdue" };
  }
  if (dayDiff === 0) return { text: `Today ${time}`, tone: "soon" };
  if (dayDiff === 1) return { text: `Tomorrow ${time}`, tone: "soon" };
  return { text: d.toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), tone: dayDiff <= 3 ? "soon" : "later" };
}

export const DUE_TONE = {
  overdue: "text-destructive",
  soon: "text-amber-700",
  later: "text-muted-foreground",
} as const;

/**
 * Clickable column header. Clicking a new column sorts by it in its natural
 * direction (newest / highest first); clicking the active column flips it.
 */
/** Sort links for narrow screens, where table headers are hidden and rows become cards. */
export function SortBar({ cols, active, dir, firstDir, href }: {
  cols: [label: string, col: string][];
  active: string | null;
  dir: "asc" | "desc";
  firstDir: Record<string, "asc" | "desc">;
  href: (sort: string, dir: "asc" | "desc") => string;
}) {
  return (
    <nav aria-label="Sort" className="mb-3 flex flex-wrap items-center gap-1.5 text-[13px] min-[1100px]:hidden">
      <span className="text-muted-foreground">Sort:</span>
      {cols.map(([label, col]) => {
        const on = active === col;
        const next = on ? (dir === "asc" ? "desc" : "asc") : firstDir[col];
        const Icon = !on ? null : dir === "asc" ? ArrowUp : ArrowDown;
        return (
          <Link
            key={col}
            href={href(col, next)}
            scroll={false}
            aria-current={on ? "true" : undefined}
            className={`inline-flex min-h-10 items-center gap-1 rounded-md px-2.5 shadow-[0_0_0_1px_var(--border)] ${on ? "bg-card font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {label}
            {Icon && <Icon aria-hidden className="size-3.5" />}
            {on && <span className="sr-only">{dir === "asc" ? ", ascending" : ", descending"}</span>}
          </Link>
        );
      })}
    </nav>
  );
}

/**
 * "Then by": a second sort column that orders rows the first one leaves tied, e.g. Posted
 * (newest day first), then Salary (best paid first within each day). Shown at every width.
 */
export function ThenBar({ cols, primary, then, firstDir, href }: {
  cols: [label: string, col: string][];
  primary: string;
  then: { key: string; dir: "asc" | "desc" } | null;
  firstDir: Record<string, "asc" | "desc">;
  href: (then: string | null, dir: "asc" | "desc") => string;
}) {
  const primaryLabel = cols.find(([, c]) => c === primary)?.[0] ?? primary;
  return (
    <nav aria-label="Second sort" className="mb-3 flex flex-wrap items-center gap-1.5 text-[13px]">
      <span className="text-muted-foreground">{primaryLabel} first, then by:</span>
      {cols
        .filter(([, col]) => col !== primary)
        .map(([label, col]) => {
          const on = then?.key === col;
          const next = on ? (then!.dir === "asc" ? "desc" : "asc") : firstDir[col];
          const Icon = !on ? null : then!.dir === "asc" ? ArrowUp : ArrowDown;
          return (
            <Link
              key={col}
              href={href(col, next)}
              scroll={false}
              aria-current={on ? "true" : undefined}
              className={`inline-flex min-h-10 items-center gap-1 rounded-md px-2.5 shadow-[0_0_0_1px_var(--border)] md:min-h-8 ${on ? "bg-card font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {label}
              {Icon && <Icon aria-hidden className="size-3.5" />}
              {on && <span className="sr-only">{then!.dir === "asc" ? ", ascending" : ", descending"}</span>}
            </Link>
          );
        })}
      {then && (
        <Link href={href(null, "desc")} scroll={false} className="link inline-flex min-h-10 items-center px-1 md:min-h-8">
          Clear
        </Link>
      )}
    </nav>
  );
}

export function SortHeader({ label, col, active, dir, firstDir, href, className = "" }: {
  label: string;
  col: string;
  active: boolean;
  dir: "asc" | "desc";
  firstDir: "asc" | "desc";
  href: (sort: string, dir: "asc" | "desc") => string;
  className?: string;
}) {
  const next = active ? (dir === "asc" ? "desc" : "asc") : firstDir;
  const Icon = !active ? ChevronsUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <th className={className} aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}>
      <Link
        href={href(col, next)}
        scroll={false}
        className={`-mx-1 inline-flex items-center gap-1 rounded px-1 hover:bg-hover ${className.includes("text-right") ? "flex-row-reverse" : ""}`}
        title={`Sort by ${label.toLowerCase()} (${next === "asc" ? "ascending" : "descending"})`}
      >
        {label}
        <Icon aria-hidden className={`size-3.5 ${active ? "text-foreground" : "text-muted-foreground/60"}`} />
      </Link>
    </th>
  );
}
