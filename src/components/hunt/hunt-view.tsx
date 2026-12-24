"use client";

import { Check, Clock, Minus, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { SiteLogo } from "@/components/site-logo";
import { Banner, Bar, Facts, num, PageHead, SectionHead } from "@/components/ui";
import type { NodeDef } from "@/lib/hunt/catalog";
import { groupReasons } from "@/lib/hunt/reasons";
import type { HuntRun, RunKind } from "@/lib/hunt/types";
import type { SessionSiteName } from "@/lib/session-status";
import { taskProgress } from "@/lib/task-progress";
import { SearchDialog } from "./search-dialog";
import { SiteLogin } from "./site-login";
import {
  isSearch, KIND_NAME, latestSearch, ORIGIN_NAME, runOutcome, runSteps, runTitle, siteRows, siteText, spell, startedLabel, usualDuration,
  type BoardNames, type SiteRow, type StepView,
} from "./sites";
import { useHuntControl } from "./use-hunt-control";
import type { RunState } from "./use-hunt-events";
import { runElapsedMs, SOURCE_IDS, totalNew } from "./view";

/** /hunt: the running search site by site, or what the last one found. */
export function HuntView({ initialRuns, initialActive, initialState, runId, nodesByKind, boards, signedIn, serverNow }: {
  initialRuns: HuntRun[];
  initialActive: HuntRun | null;
  initialState: RunState | null;
  /** Opened from the history: stay on this run. */
  runId: number | null;
  nodesByKind: Record<RunKind, NodeDef[]>;
  boards: BoardNames;
  signedIn: SessionSiteName[];
  serverNow: number;
}) {
  const c = useHuntControl({ initialRuns, initialActive, initialState, initialSelected: runId ?? "live", latest: latestSearch, serverNow });
  const [asking, setAsking] = useState(false);
  const [logins, setLogins] = useState(signedIn);
  const onLogin = useCallback((site: SessionSiteName) => setLogins((s) => (s.includes(site) ? s : [...s, site])), []);

  const { run, graph, dead, now } = c;
  const usual = usualDuration(c.runs);
  const start = async () => {
    if (await c.startHunt()) setAsking(false);
  };
  const dialog = (
    <SearchDialog open={asking} onClose={() => setAsking(false)} options={c.options} onOptions={c.setOptions} onStart={() => void start()} pending={c.pending === "hunt"} blocked={c.busy} error={c.message} usual={usual ? spell(usual) : null} />
  );
  if (!run) return dialog;

  const defs = nodesByKind[run.kind] ?? nodesByKind.hunt;
  const view = { defs, boards, graph, run, dead, loaded: c.loaded };
  const outcome = runOutcome(run, dead);
  const live = outcome === "running";
  const search = isSearch(run.kind);
  const rows = siteRows(view);
  const steps = runSteps(view);
  const at = steps.findIndex((s) => s.state === "active");
  const elapsed = spell(runElapsedMs(run, dead, now));
  const reasons = groupReasons(...[...SOURCE_IDS, "refilter" as const].map((id) => graph.nodes[id]?.reasons ?? {}));

  const sub = c.pendingTask ? (
    "Pencarian baru lagi disiapin…"
  ) : live ? (
    <>
      {run.stop_requested ? "Lagi berhenti, nunggu yang sekarang kelar" : (
        <>
          <span className="max-lg:hidden">Sudah jalan {elapsed}. Lo boleh tutup halaman ini, pencarian tetap lanjut</span>
          <span className="lg:hidden">{at >= 0 ? `Langkah ${at + 1} dari ${steps.length}. ` : ""}Lo boleh tutup halaman ini</span>
        </>
      )}
    </>
  ) : (
    // The browser can be in another time zone than the server (a trip, a tunnel).
    <span suppressHydrationWarning>{`${search ? "Pencarian" : KIND_NAME[run.kind]} ${startedLabel(run.started_at, now)}, ${outcome === "done" ? "selesai dalam" : "berhenti setelah"} ${elapsed}`}</span>
  );

  const stopButton = (className: string) => (
    <button type="button" className={`btn btn-danger ${className}`} disabled={run.stop_requested} onClick={() => void c.stopRun()}>
      {run.stop_requested ? "Lagi berhenti…" : "Berhenti"}
    </button>
  );

  return (
    <>
      <PageHead
        back={runId ? { href: "/hunt?view=history", label: "Riwayat" } : { href: "/jobs", label: "Loker" }}
        title={runTitle(run, graph, dead)}
        sub={sub}
        actions={live ? stopButton("max-lg:hidden") : (
          <>
            {!runId && <Link href="/hunt?view=history" className="btn"><Clock aria-hidden className="size-[15px]" strokeWidth={1.8} /> Riwayat</Link>}
            <button type="button" className="btn" onClick={() => setAsking(true)}>Atur pencarian</button>
            <button type="button" className="btn btn-glow" disabled={!!c.busy || !!c.pending} title={c.busy ?? undefined} onClick={() => void c.startHunt()}>
              {c.pendingTask ? "Mulai…" : "Cari lagi"}
            </button>
          </>
        )}
      />
      {dialog}
      <p role="status" className={c.message && !asking ? "-mt-3 mb-4 text-[14px] leading-5 text-destructive" : "sr-only"}>{asking ? "" : c.message}</p>

      <div className="space-y-6">
        {steps.length > 0 && (
          <>
            <ol aria-label="Langkah pencarian" className="hidden gap-2.5 lg:grid lg:grid-cols-5">
              {steps.map((s) => <StepCard key={s.key} step={s} />)}
            </ol>
            {live && <Bar className="h-2 lg:hidden" tone="ink" value={(Math.max(at, 0) + 0.5) / steps.length} />}
          </>
        )}

        {(outcome === "lost" || outcome === "failed") && (
          <Banner tone="red" title={outcome === "lost" ? "Prosesnya mati di tengah jalan" : "Ada yang gagal di tengah jalan"}>
            {outcome === "lost" && <span suppressHydrationWarning>{`Terakhir ada kabar ${startedLabel(run.last_event_at, now)}. `}</span>}{search ? "Loker yang sudah ketemu tetap kesimpan." : "Kalau masih perlu, jalankan ulang dari grafik."}
          </Banner>
        )}

        {!search ? (
          <OtherRun run={run} graph={graph} />
        ) : live ? (
          <section className="card overflow-hidden" aria-labelledby="sites-title">
            <h2 id="sites-title" className="h-section px-5 pt-[18px] pb-3.5">{num(totalNew(graph))} loker baru sejauh ini</h2>
            {rows.length === 0 && <p className="border-t border-border px-5 py-4 text-[14px] text-muted-foreground">Lagi mulai…</p>}
            <ul>
              {rows.map((r) => <LiveRow key={r.key} row={r} signedIn={!!r.site && logins.includes(r.site)} onLogin={onLogin} />)}
            </ul>
          </section>
        ) : (
          <div className="grid items-start gap-3.5 lg:grid-cols-2">
            <FoundCard rows={rows} />
            {reasons.length > 0 && <ReasonsCard reasons={reasons} />}
          </div>
        )}
        {!search && reasons.length > 0 && <ReasonsCard reasons={reasons} />}

        {!live && rows.filter((r) => r.state === "login" && r.site).map((r) => (
          <div key={r.key} className="flex flex-wrap items-center gap-x-3.5 gap-y-3 rounded-[14px] bg-tone-amber px-5 py-3.5 text-warning">
            <SiteLogo name={r.name} size={32} />
            {logins.includes(r.site!) ? (
              <>
                <p className="min-w-[min(100%,12rem)] flex-1 text-[14px] leading-5 font-medium">Udah login ke {r.name}. Cari lagi di situ biar lokernya kebaca.</p>
                <button type="button" className="btn btn-primary" disabled={!!c.busy || !!c.pending} onClick={() => c.startNode({ id: r.site === "threads" ? "threads" : "linkedin_guest", on: true, runnable: true } as NodeDef)}>
                  Cari di {r.name}
                </button>
              </>
            ) : (
              <>
                <p className="min-w-[min(100%,12rem)] flex-1 text-[14px] leading-5 font-medium">{r.name} minta login, jadi sebagian loker belum kebaca.</p>
                <SiteLogin site={r.site!} onDone={() => onLogin(r.site!)} />
              </>
            )}
          </div>
        ))}

        {live && stopButton("btn-lg w-full lg:hidden")}
        <p className="text-[14px] leading-5">
          <Link href="/hunt?view=graph" className="link inline-flex items-center max-md:min-h-10">Lihat grafik</Link>
        </p>
      </div>
    </>
  );
}

function StepCard({ step }: { step: StepView }) {
  const active = step.state === "active";
  const waiting = step.state === "waiting";
  const bad = step.state === "lost" || step.state === "failed";
  return (
    <li aria-current={active ? "step" : undefined} className={`rounded-[14px] px-4 py-3.5 ${active ? "bg-card ring-[1.5px] ring-foreground ring-inset" : waiting ? "border border-border bg-muted text-muted-foreground" : "border border-border bg-card"}`}>
      <span className="flex items-start justify-between gap-0.5 text-[14px] leading-5 font-semibold">
        {step.label}
        {step.state === "done" && <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" strokeWidth={2.2} />}
        {step.state === "skipped" && <Minus aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={2.2} />}
        {bad && <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" strokeWidth={2.2} />}
      </span>
      <span className={`mt-1 block text-[13px] leading-[18px] ${bad ? "text-destructive" : "text-muted-foreground"}`}>{step.text}</span>
    </li>
  );
}

function LiveRow({ row, signedIn, onLogin }: { row: SiteRow; signedIn: boolean; onLogin: (s: SessionSiteName) => void }) {
  const done = row.state === "done";
  const bad = row.state === "login" || row.state === "failed" || row.state === "limited" || row.state === "lost";
  const needsLogin = row.state === "login" && row.site && !signedIn;
  const site = row.site;
  return (
    <li className="flex min-h-[52px] items-center gap-3 border-t border-border px-5 py-2">
      <SiteLogo name={row.name} />
      <span className="min-w-0 flex-1 text-[15px] leading-[21px] font-semibold lg:w-[192px] lg:flex-none">{row.name}</span>
      <span className={`text-right text-[14px] leading-5 lg:flex-1 lg:text-left ${needsLogin ? "max-lg:sr-only" : ""} ${bad ? "text-destructive" : done ? "" : "text-muted-foreground"}`}>
        {row.state === "login" && signedIn ? "Udah login, dipakai di pencarian berikutnya" : siteText(row)}
        {row.state === "running" && <span aria-hidden className="mt-1 block h-1.5 w-full max-w-[260px] rounded-full bg-recessed max-lg:hidden"><span className="block h-full w-1/2 animate-pulse rounded-full bg-foreground" /></span>}
      </span>
      {done && <Check aria-hidden className="size-[17px] shrink-0 text-success" strokeWidth={2.2} />}
      {needsLogin && <SiteLogin site={site!} short onDone={() => onLogin(site!)} />}
    </li>
  );
}

function BarRow({ label, value, max, tone, logo }: { label: string; value: number; max: number; tone: "bar" | "gray"; logo?: boolean }) {
  return (
    <div className="flex items-center gap-3 text-[14px] leading-5">
      {logo && <SiteLogo name={label} size={26} />}
      <span className={logo ? "w-[116px] shrink-0 lg:w-[140px]" : "w-[132px] shrink-0 lg:w-[186px]"}>{label}</span>
      <Bar value={value / max} tone={tone} />
      <span className="w-11 shrink-0 text-right font-semibold">{num(value)}</span>
    </div>
  );
}

function FoundCard({ rows }: { rows: SiteRow[] }) {
  const found = rows.filter((r) => r.found > 0).sort((a, b) => b.found - a.found);
  const names = (states: SiteRow["state"][]) => rows.filter((r) => !r.found && states.includes(r.state)).map((r) => r.name).join(", ");
  const rest: [string, string][] = [
    ["Nggak ada yang baru", names(["done"])],
    ["Gagal dibuka", names(["failed", "limited"])],
    ["Nggak sempat dicek", names(["missed", "waiting", "lost", "running"])],
  ];
  const partial = rows.filter((r) => r.partial && r.found).map((r) => r.name).join(", ");
  if (partial) rest.splice(1, 0, ["Sebagian gagal dibuka", partial]);
  return (
    <section className="card card-pad">
      <SectionHead title="Loker baru per situs" action={found.length > 0 && <Link href="/jobs" className="text-[14px] leading-5 font-medium text-[#45413f] hover:underline max-md:py-2.5">Lihat loker</Link>} />
      {found.length > 0 ? (
        <ul className="mt-3 space-y-[13px]">
          {found.map((r) => <li key={r.key}><BarRow logo label={r.name} value={r.found} max={found[0].found} tone="bar" /></li>)}
        </ul>
      ) : (
        <p className="mt-2 text-[14px] leading-5 text-muted-foreground">{rows.some((r) => r.state === "done") ? "Semua yang ketemu sudah pernah masuk TrackJob atau nggak lolos saringan." : "Pencariannya selesai sebelum ada situs yang beres dicek."}</p>
      )}
      {rest.some(([, v]) => v) && (
        <div className="mt-4 space-y-1 border-t border-border pt-3.5 text-[13px] leading-[18px] text-muted-foreground">
          {rest.filter(([, v]) => v).map(([k, v]) => <p key={k}><span className="font-medium text-foreground">{k}:</span> {v}</p>)}
        </div>
      )}
    </section>
  );
}

function ReasonsCard({ reasons }: { reasons: ReturnType<typeof groupReasons> }) {
  const max = Math.max(...reasons.map((r) => r.count));
  return (
    <section className="card card-pad">
      <SectionHead title="Kenapa dibuang" action={<Link href="/settings?tab=filters" className="text-[14px] leading-5 font-medium text-[#45413f] hover:underline max-md:py-2.5">Atur saringan</Link>} />
      <ul className="mt-3 space-y-[13px]">
        {reasons.map((r) => <li key={r.group}><BarRow label={r.label} value={r.count} max={max} tone="gray" /></li>)}
      </ul>
    </section>
  );
}

/** A re-check, a fill-in or a rating run: it has no sites, so the numbers in a short list. */
function OtherRun({ run, graph }: { run: HuntRun; graph: RunState["graph"] }) {
  const id = run.kind === "refilter" || run.kind === "enrich" ? run.kind : "rate";
  const node = graph.nodes[id];
  const p = node?.now ? taskProgress(node.now, node.startedAt) : null;
  return (
    <section className="card card-pad">
      <SectionHead title="Rincian" />
      <div className="mt-3.5">
        <Facts
          rows={[
            ["Jenis", KIND_NAME[run.kind]],
            ["Mulai dari", ORIGIN_NAME[run.origin]],
            ["Sampai mana", p?.total ? `${num(p.done!)} dari ${num(p.total)} loker` : null],
            // A rating counts its whole list as "seen" at the start: "Sampai mana" says how far it came.
            ["Dicek", id !== "rate" && node?.counts.seen ? `${num(node.counts.seen)} loker` : null],
            ["Dibuang", node?.counts.filtered ? `${num(node.counts.filtered)} loker` : null],
            ["Gagal dicek", node?.counts.errors ? `${num(node.counts.errors)} loker` : null],
            ["Pesan error", typeof run.totals?.error === "string" ? run.totals.error : null],
          ]}
        />
      </div>
    </section>
  );
}
