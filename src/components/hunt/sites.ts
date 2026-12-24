/**
 * The simple search page in plain words: one row per site, the five steps, and what a run is called.
 * Built on the same folded events and `shownStatus` as the graph. No React, no fetch.
 */
import { BOARD_LABEL, EXTRA_SOURCE_LABEL, type SearchConfig } from "@/lib/config";
import type { NodeDef } from "@/lib/hunt/catalog";
import { isRunDead, type GraphState } from "@/lib/hunt/state";
import type { HuntRun, NodeId, NodeView, RunKind, RunOrigin } from "@/lib/hunt/types";
import { taskProgress } from "@/lib/task-progress";
import { SOURCE_IDS, hhmm, shownStatus, totalNew, type ShownStatus } from "./view";

const num = (n: number) => n.toLocaleString("id-ID");

/** Node names on screen. The catalog keeps the English ones for the terminal and the API. */
export const NODE_NAME: Record<NodeId, string> = {
  start: "Mulai",
  linkedin_guest: "LinkedIn",
  linkedin_login: "LinkedIn (pakai login lo)",
  remote: "Situs remote",
  kalibrr: "Kalibrr",
  jobstreet: "JobStreet",
  glints: "Glints",
  web: "Pencarian web",
  threads: "Threads",
  threads_login: "Threads (pakai login lo)",
  ats: "Web karier perusahaan",
  boards: "Situs loker lain",
  gigs: "Postingan cari orang",
  firecrawl: "Firecrawl",
  refilter: "Buang yang nggak cocok",
  enrich: "Lengkapi isi",
  rate: "Nilai pakai AI",
  shortlist: "Pilih terbaik",
  expire: "Buang yang kelamaan",
  tailor_notify: "Bikin CV",
};

export const KIND_NAME: Record<RunKind, string> = {
  hunt: "Cari loker",
  pipeline: "Cari otomatis",
  scrape: "Ambil loker",
  source: "Satu situs",
  refilter: "Saring ulang",
  enrich: "Lengkapi isi",
  rate: "Nilai pakai AI",
};

export const ORIGIN_NAME: Record<RunOrigin, string> = { button: "Tombol", schedule: "Jadwal", terminal: "Terminal" };

const SEARCH_KINDS: RunKind[] = ["hunt", "pipeline", "scrape", "source"];
export const isSearch = (kind: RunKind) => SEARCH_KINDS.includes(kind);

/** What the page opens on: the newest search. A re-check that ran after it does not hide its results. */
export const latestSearch = (runs: HuntRun[]): HuntRun | undefined => runs.find((r) => isSearch(r.kind)) ?? runs[0];

/** Boards behind the two nodes that read several sites at once, by display name. */
export interface BoardNames {
  remote: string[];
  boards: string[];
}

export function boardNames(cfg: SearchConfig): BoardNames {
  const b = cfg.extraSources.boards;
  return {
    remote: cfg.remoteBoards.sources.map((s) => BOARD_LABEL[s]),
    boards: (Object.keys(b) as (keyof typeof b)[]).filter((k) => b[k]).map((k) => EXTRA_SOURCE_LABEL[k]),
  };
}

export type SiteState = "waiting" | "running" | "done" | "login" | "limited" | "failed" | "missed" | "lost";

export interface SiteRow {
  key: string;
  name: string;
  state: SiteState;
  /** New jobs saved from this site. */
  found: number;
  /** Finished, but some of its searches failed. */
  partial: boolean;
  /** Which login window helps when `state` is `login`. */
  site: "threads" | "linkedin" | null;
}

const STATE: Record<ShownStatus, SiteState> = {
  idle: "waiting", queued: "waiting", loading: "waiting", running: "running", done: "done", warn: "done", login_needed: "login",
  rate_limited: "limited", failed: "failed", skipped: "missed", stopped: "missed", not_reached: "missed", off: "missed", no_signal: "lost",
};

/** The signed-in search a source falls back to. It has no row of its own. */
const FALLBACK: Partial<Record<NodeId, NodeId>> = { linkedin_guest: "linkedin_login", threads: "threads_login" };

export interface RunView {
  defs: NodeDef[];
  boards: BoardNames;
  graph: GraphState;
  run: Pick<HuntRun, "status" | "kind"> | null;
  dead: boolean;
  loaded: boolean;
}

/**
 * One row per site, in the order a run visits them. LinkedIn and Threads count their signed-in search
 * on the same row. A site that is switched off now still shows for an old run that read it, and a run
 * of one site shows only what it touched.
 */
export function siteRows({ defs, boards, graph, run, dead, loaded }: RunView): SiteRow[] {
  const rows: SiteRow[] = [];
  const byId = new Map(defs.map((d) => [d.id, d]));
  for (const id of SOURCE_IDS) {
    if (id === "linkedin_login" || id === "threads_login") continue;
    const view = graph.nodes[id];
    const backup = FALLBACK[id] ? graph.nodes[FALLBACK[id]] : undefined;
    if (!view && !backup && (run?.kind === "source" || !byId.get(id)?.on)) continue;
    const shown = (v: NodeView | undefined) => shownStatus({ on: true }, v, run, loaded, dead);
    const status = shown(backup ?? view);
    const state = STATE[status];
    const site = id === "threads" ? "threads" : id === "linkedin_guest" ? "linkedin" : null;

    const names = id === "remote" ? boards.remote : id === "boards" ? boards.boards : null;
    if (names) {
      const subs = view?.subs ?? {};
      for (const name of new Set([...names, ...Object.keys(subs)])) {
        const sub = subs[name];
        // The node only says that some board failed; the one without any posting is the one.
        const failed = status === "warn" && !(sub?.fetched ?? sub?.seen);
        rows.push({ key: `${id}:${name}`, name, state: failed ? "failed" : state, found: sub?.inserted ?? 0, partial: false, site });
      }
      continue;
    }
    rows.push({
      key: id,
      name: NODE_NAME[id],
      state,
      found: (view?.counts.inserted ?? 0) + (backup?.counts.inserted ?? 0),
      partial: status === "warn",
      site,
    });
  }
  return rows;
}

export function siteText(row: SiteRow): string {
  switch (row.state) {
    case "waiting": return "Nunggu giliran";
    case "running": return row.found ? `Lagi dicek, ${num(row.found)} baru` : "Lagi dicek";
    case "done": return `${row.found ? `${num(row.found)} loker baru` : "Nggak ada yang baru"}${row.partial ? ", sebagian gagal dibuka" : ""}`;
    case "login": return row.found ? `${num(row.found)} loker baru, lalu minta login` : "Situs minta login";
    case "limited": return "Situs lagi membatasi, coba lagi nanti";
    case "failed": return "Gagal dibuka";
    case "missed": return "Nggak sempat dicek";
    case "lost": return "Terputus";
  }
}

/** Why a finished search shows no new jobs. */
export function nothingFound(rows: SiteRow[]): string {
  if (rows.some((r) => r.state === "done")) return "Semua yang ketemu sudah pernah masuk TrackJob atau nggak lolos saringan.";
  if (rows.length && rows.every((r) => r.state === "failed")) return "Nggak ada situs yang kebuka. Cek internet lo, terus cari lagi.";
  return "Pencariannya selesai sebelum ada situs yang beres dicek.";
}

/** Jobs the filters threw out: while searching, and in the re-check after it. */
export function droppedCount(graph: GraphState): number {
  return [...SOURCE_IDS, "refilter" as const].reduce((a, id) => a + (graph.nodes[id]?.counts.filtered ?? 0), 0);
}

export type StepState = "waiting" | "active" | "done" | "skipped" | "failed" | "lost";
export interface StepView {
  key: "search" | "drop" | "fill" | "rate" | "pick";
  label: string;
  state: StepState;
  text: string;
}

/** Why the AI step did nothing, from the note the run left on it. */
function skippedText(note: string | null): string {
  if (!note) return "Dilewati";
  if (/logged out|not logged in/i.test(note)) return "Dilewati, AI belum login";
  if (/already rating/i.test(note)) return "Dilewati, AI lagi nilai yang lain";
  if (/^--no-/.test(note)) return "Dimatikan";
  if (/stopped/i.test(note)) return "Nggak sempat";
  return "Dilewati";
}

/** The five steps of a full search. Other runs do one thing and have no steps. */
export function runSteps(v: RunView): StepView[] {
  const { graph, run, dead, loaded } = v;
  if (!run || (run.kind !== "hunt" && run.kind !== "pipeline")) return [];
  const live = run.status === "running" && !dead;
  const rows = siteRows(v);
  const checked = rows.filter((r) => r.state !== "waiting" && r.state !== "running").length;
  const later = (["refilter", "enrich", "rate", "shortlist"] as const).some((id) => graph.nodes[id]);
  const found = totalNew(graph);
  const dropped = droppedCount(graph);

  const searching = live && !later;
  // Ended before every site had its turn: no check mark. (A finished run can miss a site that was switched on later.)
  const cut = !live && run.status !== "done" && rows.some((r) => r.state === "missed" || r.state === "lost");
  const search: StepView = {
    key: "search",
    label: "Cari loker",
    state: searching ? "active" : !cut ? "done" : run.status === "stopped" ? "skipped" : "lost",
    text: searching ? `${checked} dari ${rows.length} situs` : `${num(found)} loker baru`,
  };

  const step = (key: StepView["key"], id: NodeId, done: (n: NodeView) => string): StepView => {
    const node = graph.nodes[id];
    const label = NODE_NAME[id];
    const status = shownStatus({ on: true }, node, run, loaded, dead);
    if (status === "running" || status === "queued") {
      const p = taskProgress(node!.now, node!.startedAt);
      return { key, label, state: "active", text: p.total ? `${num(p.done!)} dari ${num(p.total)}` : "Lagi jalan" };
    }
    if (status === "done" || status === "warn") return { key, label, state: "done", text: done(node!) };
    if (status === "failed" || status === "rate_limited") return { key, label, state: "failed", text: "Gagal" };
    if (status === "no_signal") return { key, label, state: "lost", text: "Terputus" };
    if (status === "skipped") return { key, label, state: "skipped", text: skippedText(node!.now) };
    return live ? { key, label, state: "waiting", text: "Nunggu" } : { key, label, state: "skipped", text: "Nggak sempat" };
  };

  const drop = step("drop", "refilter", () => `${num(dropped)} dibuang`);
  // The filters also run while searching, so a skipped re-check still has a count to show.
  if (drop.state === "skipped" && dropped) Object.assign(drop, { state: "done", text: `${num(dropped)} dibuang` });

  const failed = (n: NodeView | undefined) => (n?.counts.errors ? `, ${num(n.counts.errors)} gagal` : "");
  const pick = step("pick", "shortlist", (n) => {
    const best = typeof n.extra.shortlisted === "number" ? n.extra.shortlisted : n.jobs.length;
    return best ? `${num(best)} terbaik dipilih` : "Belum ada yang cocok";
  });
  // The automatic search also makes CVs. That takes minutes, and it is what the user looks for afterwards.
  const cvs = graph.nodes.tailor_notify;
  if (run.kind === "pipeline" && cvs) {
    if (live && cvs.status === "running") Object.assign(pick, { state: "active", text: "Lagi bikin CV" });
    else if (cvs.jobs.length || cvs.counts.errors) pick.text += `, ${num(cvs.jobs.length)} CV jadi${failed(cvs)}`;
  }

  return [
    search,
    drop,
    step("fill", "enrich", (n) => {
      const filled = Object.values(n.subs).reduce((a, s) => a + (s.updated ?? 0), 0);
      return filled ? `${num(filled)} dilengkapi` : "Selesai";
    }),
    step("rate", "rate", (n) => (n.jobs.length ? `${num(n.jobs.length)} dinilai${failed(n)}` : "Nggak ada yang perlu dinilai")),
    pick,
  ];
}

export type RunOutcome = "running" | "done" | "stopped" | "failed" | "lost";

/**
 * How a run ended. `lost`: its process died. Either nobody has closed it yet (no event for 10 minutes),
 * or a newer run or a restarted worker closed it, which leaves no error text behind.
 */
export function runOutcome(run: Pick<HuntRun, "status" | "totals">, dead: boolean): RunOutcome {
  if (run.status === "running") return dead ? "lost" : "running";
  if (run.status === "failed") return typeof run.totals?.error === "string" ? "failed" : "lost";
  return run.status;
}

export const OUTCOME_NAME: Record<RunOutcome, string> = {
  running: "Lagi jalan", done: "Selesai", stopped: "Dihentikan", failed: "Gagal", lost: "Terputus",
};

/** "21 Des 14.02 · Cari loker · Terminal · Selesai" for the run picker. */
export function runLabel(run: HuntRun): string {
  const t = new Date(run.started_at);
  const day = t.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  return `${day} ${hhmm(run.started_at)} · ${KIND_NAME[run.kind]} · ${ORIGIN_NAME[run.origin]} · ${OUTCOME_NAME[runOutcome(run, isRunDead(run.last_event_at, new Date()))]}`;
}

const DOING: Record<RunKind, string> = {
  hunt: "Lagi nyari loker baru", pipeline: "Lagi nyari loker baru", scrape: "Lagi nyari loker baru", source: "Lagi nyari di satu situs",
  refilter: "Lagi nyaring ulang loker", enrich: "Lagi ngelengkapin isi loker", rate: "Lagi nilai loker pakai AI",
};

/** The page title: what is happening, or what came out of it. */
export function runTitle(run: Pick<HuntRun, "status" | "totals" | "kind">, graph: GraphState, dead: boolean): string {
  const outcome = runOutcome(run, dead);
  if (outcome === "running") return DOING[run.kind];
  const what = isSearch(run.kind) ? "Pencarian" : KIND_NAME[run.kind];
  if (outcome === "stopped") return `${what} dihentikan`;
  if (outcome !== "done") return `${what} ${outcome === "lost" ? "terputus" : "gagal"}`;
  if (isSearch(run.kind)) {
    const n = totalNew(graph);
    return n ? `Dapat ${num(n)} loker baru` : "Nggak ada loker baru";
  }
  if (run.kind === "refilter") {
    const n = droppedCount(graph);
    return n ? `${num(n)} loker dibuang` : "Nggak ada yang perlu dibuang";
  }
  if (run.kind === "enrich") {
    const n = Object.values(graph.nodes.enrich?.subs ?? {}).reduce((a, s) => a + (s.updated ?? 0), 0);
    return n ? `Isi ${num(n)} loker dilengkapi` : "Isi loker sudah lengkap semua";
  }
  const n = graph.nodes.rate?.jobs.length ?? 0;
  return n ? `${num(n)} loker dinilai` : "Nggak ada loker yang perlu dinilai";
}

/** 9 menit, 1 jam 5 menit, kurang dari semenit. */
export function spell(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 1) return "kurang dari semenit";
  if (m < 60) return `${m} menit`;
  return m % 60 ? `${Math.floor(m / 60)} jam ${m % 60} menit` : `${m / 60} jam`;
}

/** How long a full search usually takes: the middle one of the finished ones, or null without any. */
export function usualDuration(runs: Pick<HuntRun, "kind" | "status" | "started_at" | "finished_at">[]): number | null {
  const ms = runs
    .filter((r) => r.kind === "hunt" && r.status === "done" && r.finished_at)
    .map((r) => Date.parse(r.finished_at!) - Date.parse(r.started_at))
    .sort((a, b) => a - b);
  return ms.length ? ms[Math.floor(ms.length / 2)] : null;
}

/** "hari ini 14.07", "kemarin 17.49", "21 Des 10.22": when a run started, inside a sentence. */
export function startedLabel(iso: string, now: number): string {
  const t = new Date(iso);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(new Date(now)) - midnight(t)) / 86_400_000);
  const day = days === 0 ? "hari ini" : days === 1 ? "kemarin" : t.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  return `${day} ${hhmm(iso)}`;
}
