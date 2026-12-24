"use client";

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";
import { ChevronDown, ChevronRight, ExternalLink, LogIn, Play, Settings } from "lucide-react";
import Link from "next/link";
import type { ReactNode, MouseEvent } from "react";
import type { NodeDef } from "@/lib/hunt/catalog";
import type { HuntRun, NodeId, NodeView } from "@/lib/hunt/types";
import { formatDuration } from "@/lib/task-progress";
import {
  STATUS_LABEL, STATUS_TONE, NODE_W, hhmm, insertedDelta, isSource, loginSite, mainMetric, rateProgress, runAction,
  scoreHistogram, subTable, topReasons, type RunJob, type ShownStatus,
} from "./view";
import { ORIGIN_NAME } from "./sites";

/** Everything one node card needs; the canvas and the list view pass the same thing. */
export interface HuntNodeData extends Record<string, unknown> {
  def: NodeDef;
  view: NodeView | undefined;
  status: ShownStatus;
  /** Outlined as the node the run will reach next. */
  isNext: boolean;
  expanded: boolean;
  run: HuntRun | null;
  /** The same node in the previous finished run of the same kind (for the delta). */
  prevView: NodeView | undefined;
  prevRunId: number | null;
  jobs: Record<number, RunJob>;
  /** Why Run buttons are disabled (a run is active), or null. */
  busy: string | null;
  /** This node, or the login node it falls back to, got LOGIN_OK in this run. */
  signedIn: boolean;
  /** A Run or login request for this node is in flight. */
  pending: boolean;
  now: number;
  onToggle: (id: NodeId) => void;
  onRun: (def: NodeDef) => void;
  onSignin: (id: NodeId, site: "threads" | "linkedin") => void;
}

export type HuntFlowNode = Node<HuntNodeData, "hunt">;

/**
 * Port labels: what flows in and out of each node. Source ports carry no label: a dozen of them
 * stacked would bury the wires, and each source's wire already says "N new".
 */
function ports(id: NodeId): { in: string | null; out: string | null } {
  if (id === "start") return { in: null, out: "mulai" };
  if (id === "expire") return { in: null, out: "lalu" };
  if (isSource(id)) return { in: null, out: null };
  if (id === "refilter") return { in: "loker baru", out: "lolos" };
  if (id === "enrich") return { in: "loker", out: "lengkap" };
  if (id === "rate") return { in: "loker", out: "dinilai" };
  if (id === "shortlist") return { in: "dinilai", out: "terbaik" };
  return { in: "terbaik", out: null };
}

/** Column names of the per-site table: the keys the run reports. */
const COLUMN: Record<string, string> = {
  fetched: "diambil", matched: "cocok", seen: "dicek", attempted: "dicoba", inserted: "baru", updated: "dilengkapi", known: "sudah ada", duplicates: "dobel",
  skipped: "dibuang", filtered: "dibuang", closed: "tutup", missing: "kosong", failed: "gagal", errors: "error", shortlisted: "terpilih",
};

const stop = (e: MouseEvent) => e.stopPropagation();

function Chip({ status }: { status: ShownStatus }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-recessed px-1.5 py-px text-[12px] leading-4 whitespace-nowrap text-muted-foreground">
      <span aria-hidden className={`dot ${STATUS_TONE[status]}`} />
      {STATUS_LABEL[status]}
    </span>
  );
}

function Row({ k, v }: { k: ReactNode; v: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{k}</span>
      <span className="num text-right text-foreground">{v}</span>
    </div>
  );
}

function fmtValue(v: unknown): string {
  if (v == null) return "–";
  if (typeof v === "boolean") return v ? "ya" : "nggak";
  if (Array.isArray(v)) return v.length ? v.join(" ") : "–";
  if (typeof v === "object") {
    const parts = Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k} ${fmtValue(x)}`);
    return parts.length ? parts.join(", ") : "–";
  }
  return String(v);
}

const duration = (view: NodeView, now: number) => {
  if (!view.startedAt) return null;
  const end = view.endedAt ? Date.parse(view.endedAt) : now;
  return formatDuration(end - Date.parse(view.startedAt));
};

function JobList({ ids, jobs, limit = 50 }: { ids: number[]; jobs: Record<number, RunJob>; limit?: number }) {
  if (!ids.length) return null;
  const shown = ids.slice(0, limit);
  return (
    <ul className="nowheel max-h-48 space-y-1 overflow-y-auto pr-1">
      {shown.map((id) => {
        const j = jobs[id];
        return (
          <li key={id} className="flex items-baseline gap-2">
            <span className="num w-7 shrink-0 text-right text-muted-foreground">{j?.score ?? "–"}</span>
            <Link href={`/jobs/${id}`} onClick={stop} className="nodrag min-w-0 flex-1 truncate link" title={j ? `${j.title}, ${j.company} · ${j.location}` : `Loker #${id}`}>
              {j ? `${j.title}, ${j.company}` : `Loker #${id}`}
            </Link>
          </li>
        );
      })}
      {ids.length > limit && <li className="text-muted-foreground">+{ids.length - limit} lagi</li>}
    </ul>
  );
}

function Histogram({ buckets }: { buckets: number[] }) {
  const max = Math.max(1, ...buckets);
  return (
    <div>
      <div className="flex h-10 items-end gap-0.5" role="img" aria-label={`Sebaran nilai: ${buckets.map((n, i) => `${i * 10}-an ${n}`).join(", ")}`}>
        {buckets.map((n, i) => (
          <div key={i} className="flex-1 rounded-sm bg-primary/70" style={{ height: `${n ? Math.max(8, (n / max) * 100) : 2}%`, opacity: n ? 1 : 0.25 }} title={`${i * 10}–${i === 9 ? 100 : i * 10 + 9}: ${n}`} />
        ))}
      </div>
      <div className="mt-0.5 flex justify-between text-[10px] text-muted-foreground">
        <span>0</span>
        <span>50</span>
        <span>100</span>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1 border-t border-border pt-2">
      <div className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{title}</div>
      {children}
    </div>
  );
}

/** The expanded part of a node: every number the run reported for it. */
function Detail({ d }: { d: HuntNodeData }) {
  const { def, view, jobs, now } = d;
  if (!view) {
    return <p className="border-t border-border pt-2 text-muted-foreground">{d.status === "not_reached" ? "Pencarian ini nggak sampai ke sini." : "Belum ada kabar."}</p>;
  }
  const id = def.id;
  const c = view.counts;
  const reasons = topReasons(view.reasons, 3);
  const subs = subTable(view.subs);
  const dur = duration(view, now);
  const delta = isSource(id) ? insertedDelta(view, d.prevView) : null;
  const ex = view.extra;
  const skipExtra = new Set(["within", "flags", "origin", "database", "requests", "rateLimitedAt", "searchesUsed", "maxSearches", "total", "perSource", "scored", "failed"]);
  const otherExtra = Object.entries(ex).filter(([k]) => !skipExtra.has(k));

  return (
    <div className="space-y-2">
      {id === "start" && (
        <Section title="Pencarian">
          <Row k="Loker yang diposting" v={fmtValue(ex.within)} />
          {ex.flags != null && <Row k="Pilihan" v={fmtValue(ex.flags)} />}
          <Row k="Mulai dari" v={d.run ? ORIGIN_NAME[d.run.origin] : "–"} />
          <Row k="Database" v={fmtValue(ex.database)} />
          {d.run && <Row k="Mulai" v={hhmm(d.run.started_at)} />}
        </Section>
      )}

      {isSource(id) && (
        <Section title="Jumlah">
          <Row k="Dicek" v={c.seen} />
          <Row k="Baru" v={<>{c.inserted}{delta && <span className="ml-1.5 text-muted-foreground" title="Dibanding pencarian sebelumnya">{delta}</span>}</>} />
          <Row k="Sudah ada di TrackJob" v={c.known} />
          <Row k="Dobel" v={c.duplicates} />
          <Row k="Dibuang" v={c.filtered} />
          <Row k="Gagal" v={c.errors} />
        </Section>
      )}

      {!isSource(id) && id !== "start" && id !== "rate" && (c.seen || c.filtered || c.inserted || c.errors) > 0 && (
        <Section title="Jumlah">
          {c.seen > 0 && <Row k={id === "refilter" ? "Dicek ulang" : "Dicek"} v={c.seen} />}
          {c.filtered > 0 && <Row k={id === "refilter" ? "Dibuang" : "Tersaring"} v={c.filtered} />}
          {c.inserted > 0 && <Row k="Tersimpan" v={c.inserted} />}
          {c.errors > 0 && <Row k="Gagal" v={c.errors} />}
        </Section>
      )}

      {id === "linkedin_guest" && (ex.requests != null || ex.rateLimitedAt != null) && (
        <Section title="LinkedIn">
          <Row k="Halaman dibuka" v={fmtValue(ex.requests)} />
          <Row k="Dibatasi LinkedIn" v={ex.rateLimitedAt ? `di ${fmtValue(ex.rateLimitedAt)}` : "nggak"} />
        </Section>
      )}

      {(id === "linkedin_login" || id === "threads_login") && (
        <Section title="Login lo">
          {ex.maxSearches != null && <Row k="Pencarian dipakai" v={`${fmtValue(ex.searchesUsed)} dari ${fmtValue(ex.maxSearches)}`} />}
          <p className="text-muted-foreground">Cadangan saja, dipakai kalau pencarian tanpa login dibatasi. Jumlahnya dibatasi, dan risiko ke akun sudah lo setujui.</p>
        </Section>
      )}

      {id === "rate" && <RateDetail d={d} />}

      {id === "shortlist" && ex.perSource != null && typeof ex.perSource === "object" && (
        <Section title="Loker baru per situs">
          {Object.entries(ex.perSource as Record<string, number>).map(([s, n]) => <Row key={s} k={s} v={n} />)}
        </Section>
      )}

      {reasons.length > 0 && (
        <Section title="Kenapa dibuang">
          {reasons.map(([r, n]) => <Row key={r} k={r} v={n} />)}
        </Section>
      )}

      {subs.rows.length > 0 && id !== "rate" && (
        <Section title={id === "remote" || id === "boards" ? "Per situs" : id === "ats" ? "Per perusahaan" : "Bagian"}>
          <div className="nowheel max-h-48 overflow-auto">
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-muted-foreground">
                  <th className="pr-2 text-left font-normal" />
                  {subs.columns.map((k) => <th key={k} className="px-1 text-right font-normal">{COLUMN[k] ?? k}</th>)}
                </tr>
              </thead>
              <tbody>
                {subs.rows.map((r) => (
                  <tr key={r.name}>
                    <td className="max-w-24 truncate pr-2" title={r.name}>{r.name}</td>
                    {subs.columns.map((k) => <td key={k} className="num px-1 text-right">{r.values[k] ?? ""}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {otherExtra.length > 0 && id !== "start" && (
        <Section title="Hasil">
          {otherExtra.map(([k, v]) => <Row key={k} k={k} v={fmtValue(v)} />)}
        </Section>
      )}

      {view.lastError && (
        <Section title="Error terakhir">
          <p className="text-destructive [overflow-wrap:anywhere]">{view.lastError}</p>
        </Section>
      )}

      <Section title="Waktu">
        {dur && <Row k="Lama" v={dur} />}
        {view.startedAt && <Row k="Mulai" v={hhmm(view.startedAt)} />}
        {view.endedAt && <Row k="Selesai" v={hhmm(view.endedAt)} />}
      </Section>

      {view.jobs.length > 0 && id !== "rate" && (
        <Section title={id === "shortlist" ? `${view.jobs.length} terbaik` : isSource(id) ? "Loker baru" : "Loker"}>
          <JobList ids={view.jobs} jobs={jobs} limit={id === "shortlist" ? 15 : 50} />
        </Section>
      )}
    </div>
  );
}

function RateDetail({ d }: { d: HuntNodeData }) {
  const view = d.view!;
  const p = rateProgress(view, d.now);
  const buckets = scoreHistogram(view.jobs.map((id) => d.jobs[id]?.score));
  const shortlisted = view.subs.scores?.shortlisted ?? 0;
  return (
    <>
      <Section title="Sejauh ini">
        <Row k="Dinilai" v={`${p.done} dari ${p.total}`} />
        {p.percent != null && <Row k="Persen" v={`${p.percent}%`} />}
        {p.etaMs != null && <Row k="Sisa waktu" v={`~${formatDuration(p.etaMs)}`} />}
        <Row k="Gagal" v={p.failed} />
        <Row k="Masuk Cocok" v={shortlisted} />
      </Section>
      {view.jobs.length > 0 && (
        <Section title="Sebaran nilai">
          <Histogram buckets={buckets} />
        </Section>
      )}
      {view.jobs.length > 0 && (
        <Section title="Sudah dinilai">
          <JobList ids={view.jobs} jobs={d.jobs} />
        </Section>
      )}
    </>
  );
}

/** Run / Run again / Login, as the node's state allows. */
function Actions({ d }: { d: HuntNodeData }) {
  const { def, status } = d;
  const action = runAction(def);
  const site = loginSite(def.id);
  const needsLogin = status === "login_needed" && site != null;
  const ran = status === "done" || status === "warn" || status === "failed" || status === "stopped" || status === "rate_limited";
  const runLabel = def.id === "start" ? "Cari loker" : d.signedIn || ran ? "Jalankan lagi" : "Jalankan";
  if (!action && !needsLogin) return null;
  return (
    <div className="ml-auto flex shrink-0 flex-wrap justify-end gap-1">
      {needsLogin && (
        <button
          type="button"
          className="nodrag btn btn-sm"
          disabled={d.pending}
          onClick={(e) => {
            stop(e);
            d.onSignin(def.id, site);
          }}
          title="Buka jendela browser di laptop ini. Lo login sendiri di situ."
        >
          <LogIn className="size-3.5" /> Login
        </button>
      )}
      {action && (
        <span title={d.busy ?? undefined} className="inline-flex">
          <button
            type="button"
            className="nodrag btn btn-sm"
            disabled={!!d.busy || d.pending}
            onClick={(e) => {
              stop(e);
              d.onRun(def);
            }}
          >
            <Play className="size-3.5" /> {d.pending ? "Mulai…" : runLabel}
          </button>
        </span>
      )}
    </div>
  );
}

/** One node card: stripe, label, status chip, main number, "now" line; the detail when expanded. */
export function NodeCard({ d, className = "" }: { d: HuntNodeData; className?: string }) {
  const { def, view, status } = d;

  if (status === "off") {
    return (
      <div className={`card relative flex items-center gap-2 overflow-hidden py-2 pr-2.5 pl-4 text-[12px] text-muted-foreground opacity-80 ${className}`}>
        <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${STATUS_TONE.off}`} />
        <span className="min-w-0 flex-1 truncate font-medium">{def.label}</span>
        <span>mati</span>
        {def.settingsHref && (
          <Link href={def.settingsHref} onClick={stop} className="nodrag link inline-flex items-center gap-0.5" title="Nyalain di Pengaturan">
            <Settings className="size-3" /> Pengaturan
          </Link>
        )}
      </div>
    );
  }

  const metric = mainMetric(def.id, view);
  const outline = status === "running" ? "ring-2 ring-primary" : d.isNext ? "outline-2 outline-offset-2 outline-dashed outline-primary/60" : "";
  return (
    <div className={`card relative overflow-hidden text-[12px] ${outline} ${className}`}>
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${STATUS_TONE[status]}`} />
      <div className="space-y-1.5 py-2 pr-2.5 pl-4">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="nodrag -ml-1 inline-flex items-center justify-center rounded p-0.5 text-muted-foreground hover:bg-hover max-md:-ml-3 max-md:size-10"
            aria-expanded={d.expanded}
            aria-label={`${d.expanded ? "Tutup" : "Lihat"} rincian ${def.label}`}
            onClick={(e) => {
              stop(e);
              d.onToggle(def.id);
            }}
          >
            {d.expanded ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          </button>
          <span className="min-w-0 flex-1 truncate text-[15px] leading-5 font-semibold text-foreground">{def.label}</span>
          {def.paid && <span className="rounded bg-amber-100 px-1 text-[10.5px] font-medium text-amber-900" title="Makan kredit Firecrawl. Cuma jalan kalau dinyalain di Pengaturan.">berbayar</span>}
          <Chip status={status} />
        </div>

        <div className="flex items-baseline gap-1.5">
          {metric ? (
            <>
              <span className="num text-[22px] leading-7 font-semibold text-foreground">{metric.value}</span>
              <span className="text-muted-foreground">{metric.label}</span>
            </>
          ) : (
            <span className="text-muted-foreground">–</span>
          )}
          {def.onNote && <span className="rounded bg-recessed px-1 text-[10.5px] whitespace-nowrap text-muted-foreground">{def.onNote}</span>}
          <Actions d={d} />
        </div>

        <p className="truncate text-muted-foreground" title={view?.now ?? undefined}>{view?.now || (view?.lastError ? `Error: ${view.lastError}` : " ")}</p>

        {d.expanded && <Detail d={d} />}
        {d.expanded && def.settingsHref && (
          <Link href={def.settingsHref} onClick={stop} className="nodrag link inline-flex items-center gap-1">
            Atur situs di Pengaturan <ExternalLink className="size-3" />
          </Link>
        )}
      </div>
    </div>
  );
}

/** The node on the canvas: the card plus its labelled ports. */
export function HuntNode({ data }: NodeProps<HuntFlowNode>) {
  const id = data.def.id;
  const p = ports(id);
  const off = data.status === "off";
  const hasIn = id !== "start" && id !== "expire";
  const hasOut = id !== "tailor_notify";
  return (
    <div style={{ width: data.expanded ? NODE_W + 88 : NODE_W }}>
      {!off && hasIn && <Handle type="target" position={Position.Left} isConnectable={false} className="!size-2 !border-0 !bg-muted-foreground" />}
      {!off && p.in && <span className="pointer-events-none absolute top-1/2 right-full mr-2 -translate-y-1/2 text-[10px] whitespace-nowrap text-muted-foreground">{p.in}</span>}
      <NodeCard d={data} />
      {!off && hasOut && <Handle type="source" position={Position.Right} isConnectable={false} className="!size-2 !border-0 !bg-muted-foreground" />}
      {!off && p.out && <span className="pointer-events-none absolute top-1/2 left-full ml-2 -translate-y-1/2 text-[10px] whitespace-nowrap text-muted-foreground">{p.out}</span>}
    </div>
  );
}
