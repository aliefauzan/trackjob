import { usableLogo } from "@/lib/company-logo";
import Link from "next/link";
import { ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, ChevronsUpDown, TriangleAlert, X } from "lucide-react";
import type { ReactNode } from "react";
import { STAGE_LABEL, type Stage } from "@/lib/types";
import { LogoImage } from "./logo-image";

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
 * Top of every page: a title that already answers the page's question, one grey
 * line under it, and at most three buttons. `back` adds the way up.
 */
export function PageHead({ title, sub, actions, back }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; back?: { href: string; label: string } }) {
  return (
    <header className="mb-6">
      {back && (
        <Link href={back.href} className="mb-3 inline-flex items-center gap-1.5 text-[14px] font-medium text-[#45413f] hover:text-foreground max-md:min-h-10">
          <ChevronLeft aria-hidden className="size-3.5" strokeWidth={2.2} />
          {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <div className="min-w-[min(100%,16rem)] flex-1">
          <h1 className="text-[24px] leading-[30px] font-semibold tracking-[-0.02em] text-balance [overflow-wrap:anywhere] lg:text-[28px] lg:leading-[34px]">{title}</h1>
          {sub && <p className="mt-0.5 text-[15px] leading-[21px] text-muted-foreground">{sub}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}

/** @deprecated old call sites only: use PageHead. */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode; note?: ReactNode; crumb?: ReactNode; step?: unknown }) {
  return <PageHead title={title} sub={subtitle} actions={actions} />;
}

/** Pill tabs that are links. `count` is shown in grey after the label. */
export function Tabs({ label, items }: { label: string; items: { href: string; label: string; count?: number | string; active: boolean }[] }) {
  return (
    <nav className="tabs" aria-label={label}>
      {items.map((t) => (
        <Link key={t.href} href={t.href} scroll={false} aria-current={t.active ? "page" : undefined}>
          {t.label}
          {t.count != null && <span className="font-normal text-muted-foreground">{typeof t.count === "number" ? num(t.count) : t.count}</span>}
        </Link>
      ))}
    </nav>
  );
}

/** 5264 → "5.264" */
export const num = (n: number) => n.toLocaleString("id-ID");

export type Tone = "gray" | "red" | "green" | "amber" | "blue";
const TONE: Record<Tone, string> = {
  gray: "bg-recessed text-[#45413f]",
  red: "bg-tone-red text-destructive",
  green: "bg-tone-green text-success",
  amber: "bg-tone-amber text-warning",
  blue: "bg-tone-blue text-info",
};

export function Chip({ tone = "gray", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] leading-[18px] font-medium ${TONE[tone]} ${className}`}>{children}</span>;
}

/** A coloured strip with one message and its button: something needs the user. */
export function Banner({ tone = "amber", title, children, action, icon }: { tone?: Tone; title: ReactNode; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[14px] px-5 py-3.5 ${TONE[tone]}`}>
      {icon}
      <div className="min-w-[min(100%,14rem)] flex-1">
        <p className="text-[15px] leading-[21px] font-semibold [overflow-wrap:anywhere]">{title}</p>
        {children && <p className="text-[14px] leading-5 [overflow-wrap:anywhere]">{children}</p>}
      </div>
      {action}
    </div>
  );
}

/** Section title on the sheet or inside a card. */
export function SectionHead({ title, sub, action, count }: { title: ReactNode; sub?: ReactNode; action?: ReactNode; count?: number }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <h2 className="h-section">
          {title}
          {count != null && <span className="ml-2 font-normal text-muted-foreground">{num(count)}</span>}
        </h2>
        {sub && <p className="mt-0.5 text-[14px] leading-5 text-muted-foreground">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

/** Big number with the pastel corner. The gradient is for these cards only. */
export function StatCard({ label, value, hint, href }: { label: string; value: number | string; hint?: ReactNode; href?: string }) {
  const body = (
    <>
      <span className="block text-[15px] leading-[21px] font-medium text-[#45413f]">{label}</span>
      <span className="mt-1 block text-[28px] leading-[34px] font-semibold tracking-[-0.026em] lg:text-[34px] lg:leading-10">{typeof value === "number" ? num(value) : value}</span>
      {hint && <span className="mt-1 block text-[14px] leading-5 text-muted-foreground">{hint}</span>}
    </>
  );
  const cls = "block min-w-0 rounded-[14px] border border-border px-[18px] py-4 [background:var(--stat),#fff]";
  return href ? <Link href={href} className={`${cls} transition-colors hover:border-border-strong`}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** Horizontal bar. `value` is 0–1. */
export function Bar({ value, tone = "bar", className = "h-[18px]" }: { value: number; tone?: "bar" | "ink" | "gray"; className?: string }) {
  const fill = { bar: "bg-bar", ink: "bg-foreground", gray: "bg-[#dcd8d4]" }[tone];
  return (
    <span aria-hidden className={`block min-w-0 flex-1 overflow-hidden rounded-md bg-recessed ${className}`}>
      {value > 0 && <span className={`block h-full rounded-md ${fill}`} style={{ width: `${Math.max(1, Math.min(100, value * 100))}%` }} />}
    </span>
  );
}

/** Thin bars with labels: where something is in a fixed row of steps. `at` is the current index. */
export function Steps({ steps, at, label }: { steps: string[]; at: number; label: string }) {
  return (
    <>
      <ol aria-label={label} className="hidden gap-1.5 md:flex">
        {steps.map((s, i) => (
          <li key={s} aria-current={i === at ? "step" : undefined} className={`flex-1 text-[13px] leading-[18px] ${i === at ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
            <span aria-hidden className={`mb-[7px] block h-[5px] rounded-full ${i <= at ? "bg-foreground" : "bg-[#dedbd8]"}`} />
            {s}
          </li>
        ))}
      </ol>
      <div className="md:hidden">
        <div aria-hidden className="flex gap-1">
          {steps.map((s, i) => <span key={s} className={`h-[5px] flex-1 rounded-full ${i <= at ? "bg-foreground" : "bg-[#dedbd8]"}`} />)}
        </div>
        <p className="mt-2 text-[14px] font-medium">{`Tahap ${at + 1} dari ${steps.length}: ${steps[at]}`}</p>
      </div>
    </>
  );
}

const POINT = {
  green: { box: "bg-[#eef7f0]", head: "text-success", Icon: Check },
  red: { box: "bg-[#fdf0ec]", head: "text-destructive", Icon: X },
  amber: { box: "bg-[#fbf3e3]", head: "text-warning", Icon: TriangleAlert },
  gray: { box: "bg-muted", head: "text-[#45413f]", Icon: ChevronRight },
} as const;

/** Tinted box with a short list: what fits, what is missing, what to know. */
export function Points({ title, items, tone }: { title: string; items: ReactNode[]; tone: keyof typeof POINT }) {
  if (!items.length) return null;
  const { box, head, Icon } = POINT[tone];
  return (
    <section className={`rounded-[14px] p-[18px] ${box}`}>
      <h3 className={`text-[15px] leading-[21px] font-semibold ${head}`}>{title}</h3>
      <ul className="mt-2 space-y-2">
        {items.map((x, i) => (
          <li key={i} className="flex gap-2.5 text-[14px] leading-5">
            <Icon aria-hidden className={`mt-[3px] size-3.5 shrink-0 ${head}`} strokeWidth={2.4} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{x}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Label and value rows ("Lokasi  Jakarta"). Rows without a value are left out. */
export function Facts({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="space-y-3">
      {rows.filter(([, v]) => v != null && v !== "").map(([k, v]) => (
        <div key={k} className="flex gap-3 text-[14px] leading-5">
          <dt className="w-[92px] shrink-0 text-muted-foreground">{k}</dt>
          <dd className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One setting: name and explanation on the left, its control on the right. */
export function SettingRow({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-border py-3.5 first:border-t-0">
      <div className="min-w-[min(100%,14rem)] flex-1">
        <div className="text-[15px] leading-[21px] font-semibold">{title}</div>
        {sub && <div className="text-[14px] leading-5 text-muted-foreground">{sub}</div>}
      </div>
      {children}
    </div>
  );
}

/** Nothing here yet, all done, failed, not found: icon, one line, what to do next. `heading="h1"` when it is the whole page. */
export function EmptyState({ icon, title, children, action, heading: Heading = "h2" }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode; heading?: "h1" | "h2" }) {
  return (
    <div className="card flex flex-col items-center px-6 py-14 text-center">
      <span aria-hidden className="flex size-14 items-center justify-center rounded-full bg-muted [&>svg]:size-6">{icon}</span>
      <Heading className="mt-4 text-[20px] leading-[26px] font-semibold tracking-[-0.012em]">{title}</Heading>
      {children && <p className="mt-1.5 max-w-[27.5rem] text-[15px] leading-[23px] text-muted-foreground">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** "86%" in green, amber or grey. `estimate` marks a keyword guess that no AI has checked. */
export function Score({ value, estimate, className = "text-[16px] leading-[22px]" }: { value: number | null; estimate?: boolean; className?: string }) {
  if (value == null) return <span className={`text-muted-foreground ${className}`}>–</span>;
  const tone = estimate ? "text-warning" : value >= 70 ? "text-success" : value >= 50 ? "text-warning" : "text-muted-foreground";
  return <span className={`font-semibold tabular-nums ${tone} ${className}`} title={estimate ? "Perkiraan dari kata kunci, belum dinilai AI" : "Dinilai AI"}>{estimate ? "±" : ""}{value}%</span>;
}

export function ScoreBadge({ score }: { score: number | null }) {
  if (score == null) return null;
  return <Chip tone={score >= 70 ? "green" : score >= 50 ? "amber" : "gray"}>{score}% cocok</Chip>;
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

export const STAGE_CHIP: Record<Stage, Tone> = {
  new: "gray", shortlisted: "gray", ready: "blue", applied: "gray", screening: "amber", assessment: "amber", interview_hr: "amber",
  interview_user: "amber", interview_final: "amber", offer: "green", accepted: "green", rejected: "red", withdrawn: "gray", skipped: "gray",
};

export function StageBadge({ stage }: { stage: Stage }) {
  return <Chip tone={STAGE_CHIP[stage]}>{STAGE_LABEL[stage]}</Chip>;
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
  const radius = size * 0.26;
  const letters = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join("").toUpperCase();
  const initials = letters(name.replace(/[^A-Za-z0-9 ]/g, "")) || letters(name);
  const box = (
    <div aria-hidden className="flex shrink-0 items-center justify-center bg-recessed font-semibold text-[#45413f]" style={{ width: size, height: size, borderRadius: radius, fontSize: Math.max(9, size * 0.34) }}>
      {initials}
    </div>
  );
  // "/sites/…" is one of our own files. A job site's stand-in for "no logo" says less than the initials.
  const logo = src?.startsWith("/") ? src : usableLogo(src);
  return logo ? <LogoImage src={logo} size={size} radius={radius}>{box}</LogoImage> : box;
}

/** A tappable row inside a grouped list. */
export function ListRow({ href, children, chevron = true }: { href: string; children: ReactNode; chevron?: boolean }) {
  return (
    <Link href={href} className="row-link flex items-center gap-3 px-4 py-3 sm:px-5">
      {children}
      {chevron && <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
    </Link>
  );
}

export function toDate(iso: string): Date {
  return new Date(iso.includes("T") || iso.length <= 10 ? iso : iso.replace(" ", "T") + "Z");
}

const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
const clock = (d: Date) => d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "–";
  const t = toDate(iso).getTime();
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 0) {
    const f = -s;
    if (f < 3600) return `${Math.round(f / 60)} menit lagi`;
    if (f < 86400) return `${Math.round(f / 3600)} jam lagi`;
    return `${Math.round(f / 86400)} hari lagi`;
  }
  if (s < 60) return "barusan";
  if (s < 3600) return `${Math.round(s / 60)} menit lalu`;
  if (s < 86400) return `${Math.round(s / 3600)} jam lalu`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} hari lalu`;
  return fmtDate(iso);
}

/** "18 Des, 14.45" */
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "–";
  return `${fmtDate(iso)}, ${clock(toDate(iso))}`;
}

/** "18 Des", with the year when it is not this year. */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = toDate(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("id-ID", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

/** True when only the day is known (stored as midnight UTC), not the time. */
export function isDateOnly(iso: string | null | undefined): boolean {
  return !!iso && toDate(iso).getTime() % 86_400_000 === 0;
}

/** Calendar days between a date and now (local time), so "30 Nov" is "2 hari lalu" on 2 Dec at any hour. */
export function calendarDays(iso: string, now: number = Date.now()): number {
  return Math.max(0, Math.round((startOfDay(new Date(now)) - startOfDay(toDate(iso))) / 86_400_000));
}

/** "17 detik lalu", "5 menit lalu", "4 hari lalu", "3 bulan lalu": how old a posting is. */
export function ageLabel(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return "–";
  const seconds = Math.max(0, Math.floor((now - toDate(iso).getTime()) / 1000));
  if (isDateOnly(iso)) {
    // Day-only dates: count calendar days, never "8 jam lalu" for a posting from some time today.
    const days = calendarDays(iso, now);
    if (days < 1) return "hari ini";
    if (days < 30) return `${days} hari lalu`;
  }
  if (seconds < 60) return `${seconds} detik lalu`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)} menit lalu`;
  const hours = Math.floor(seconds / 3_600);
  if (hours < 24) return `${hours} jam lalu`;
  // Past a day, count calendar days so the label agrees with the date shown next to it.
  const days = Math.max(1, calendarDays(iso, now));
  if (days < 30) return `${days} hari lalu`;
  if (days < 365) return `${Math.floor(days / 30)} bulan lalu`;
  return `${Math.floor(days / 365)} tahun lalu`;
}

/** "Hari ini", "Kemarin", or "20 Nov". */
export function fmtPosted(iso: string | null | undefined): string {
  if (!iso) return "–";
  if (isDateOnly(iso)) return fmtDate(iso);
  const dayDiff = Math.round((startOfDay(new Date()) - startOfDay(toDate(iso))) / 86_400_000);
  if (dayDiff === 0) return "Hari ini";
  if (dayDiff === 1) return "Kemarin";
  return fmtDate(iso);
}

export function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  return calendarDays(iso);
}

/** "Hari ini 10.04", "Besok 10.04", "21 Nov, 10.04", "Telat 2 hari", with an urgency tone. */
export function due(iso: string | null | undefined): { text: string; tone: "overdue" | "soon" | "later" } | null {
  if (!iso) return null;
  const d = toDate(iso);
  const now = new Date();
  const dayDiff = Math.round((startOfDay(d) - startOfDay(now)) / 86_400_000);
  if (d.getTime() < now.getTime()) return { text: dayDiff === 0 ? "Jatuh tempo hari ini" : `Telat ${-dayDiff} hari`, tone: "overdue" };
  if (dayDiff === 0) return { text: `Hari ini ${clock(d)}`, tone: "soon" };
  if (dayDiff === 1) return { text: `Besok ${clock(d)}`, tone: "soon" };
  return { text: fmtDateTime(iso), tone: dayDiff <= 3 ? "soon" : "later" };
}

export const DUE_TONE = {
  overdue: "text-destructive",
  soon: "text-warning",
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
    <nav aria-label="Urutkan" className="mb-3 flex flex-wrap items-center gap-1.5 text-[13px] min-[1100px]:hidden">
      <span className="text-muted-foreground">Urut:</span>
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
            className={`inline-flex min-h-10 items-center gap-1 rounded-full border border-border-strong px-3 ${on ? "bg-card font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {label}
            {Icon && <Icon aria-hidden className="size-3.5" />}
            {on && <span className="sr-only">{dir === "asc" ? ", naik" : ", turun"}</span>}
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
    <nav aria-label="Urutan kedua" className="mb-3 flex flex-wrap items-center gap-1.5 text-[13px]">
      <span className="text-muted-foreground">{primaryLabel} dulu, lalu:</span>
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
              className={`inline-flex min-h-10 items-center gap-1 rounded-full border border-border-strong px-3 md:min-h-8 ${on ? "bg-card font-semibold text-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {label}
              {Icon && <Icon aria-hidden className="size-3.5" />}
              {on && <span className="sr-only">{then!.dir === "asc" ? ", naik" : ", turun"}</span>}
            </Link>
          );
        })}
      {then && (
        <Link href={href(null, "desc")} scroll={false} className="link inline-flex min-h-10 items-center px-1 md:min-h-8">
          Hapus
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
        title={`Urutkan ${label.toLowerCase()} (${next === "asc" ? "naik" : "turun"})`}
      >
        {label}
        <Icon aria-hidden className={`size-3.5 ${active ? "text-foreground" : "text-muted-foreground/60"}`} />
      </Link>
    </th>
  );
}
