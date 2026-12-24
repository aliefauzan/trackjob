import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { HuntGraph } from "@/components/hunt/hunt-graph";
import { HuntView } from "@/components/hunt/hunt-view";
import { StartSearchButton } from "@/components/hunt/search-dialog";
import { boardNames, KIND_NAME, latestSearch, NODE_NAME, ORIGIN_NAME, OUTCOME_NAME, runOutcome, spell, usualDuration, type RunOutcome } from "@/components/hunt/sites";
import { RUN_KINDS } from "@/components/hunt/view";
import { Chip, EmptyState, fmtDateTime, PageHead, type Tone } from "@/components/ui";
import { graphNodes, type NodeDef } from "@/lib/hunt/catalog";
import { loadRunState } from "@/lib/hunt/load";
import { isRunDead } from "@/lib/hunt/state";
import { activeRun, listRuns } from "@/lib/hunt/store";
import type { HuntRun, RunKind } from "@/lib/hunt/types";
import { readSessionStatus, type SessionSiteName } from "@/lib/session-status";
import { getConfig } from "@/lib/settings";

export const metadata = { title: "Pencarian" };
export const dynamic = "force-dynamic";

export default async function HuntPage({ searchParams }: PageProps<"/hunt">) {
  const { view, run } = await searchParams;
  if (view === "history") return <History runs={await listRuns(50)} />;

  const [active, runs, cfg] = await Promise.all([activeRun(), listRuns(20), getConfig("search")]);
  const nodesByKind = Object.fromEntries(
    RUN_KINDS.map((k) => [k, graphNodes(cfg, k).map((n) => ({ ...n, label: NODE_NAME[n.id], onNote: n.onNote && "nyala pas nyari" }))]),
  ) as Record<RunKind, NodeDef[]>;

  if (view === "graph") {
    return (
      <>
        <PageHead back={{ href: "/hunt", label: "Pencarian" }} title="Grafik pencarian" sub="Satu kotak buat tiap situs dan langkah. Klik panahnya buat lihat angka dan lokernya, atau jalankan satu kotak saja" />
        <HuntGraph initialRuns={runs} initialActive={active} nodesByKind={nodesByKind} />
      </>
    );
  }

  const wanted = Number(run);
  const picked = Number.isInteger(wanted) && wanted > 0 ? await loadRunState(wanted) : null;
  const shown = active ?? latestSearch(runs);
  const state = picked ?? (shown ? await loadRunState(shown.id) : null);
  if (!state) {
    return (
      <>
        <PageHead back={{ href: "/jobs", label: "Loker" }} title="Pencarian loker" />
        <EmptyState icon={<Search />} title="Belum pernah nyari loker" action={<StartSearchButton />}>
          TrackJob buka semua situs yang nyala di Pengaturan, buang yang nggak cocok, lalu pilih yang terbaik.
        </EmptyState>
      </>
    );
  }
  const logins = readSessionStatus();
  return (
    <HuntView
      key={picked?.runId ?? "live"}
      initialRuns={runs}
      initialActive={active}
      initialState={state}
      runId={picked?.runId ?? null}
      nodesByKind={nodesByKind}
      boards={boardNames(cfg)}
      signedIn={(Object.keys(logins) as SessionSiteName[]).filter((s) => logins[s]?.signedInAt)}
      serverNow={new Date().getTime()}
    />
  );
}

const OUTCOME_TONE: Record<RunOutcome, Tone> = { running: "blue", done: "green", stopped: "gray", failed: "red", lost: "red" };

function History({ runs }: { runs: HuntRun[] }) {
  const usual = usualDuration(runs);
  const now = new Date();
  return (
    <>
      <PageHead back={{ href: "/hunt", label: "Pencarian" }} title="Riwayat pencarian" sub="Semua pencarian, dari tombol maupun terminal" actions={<StartSearchButton usual={usual ? spell(usual) : null} />} />
      {runs.length === 0 ? (
        <EmptyState icon={<Search />} title="Belum ada pencarian">Hasilnya muncul di sini setelah pencarian pertama.</EmptyState>
      ) : (
        <div className="card overflow-hidden">
          <table className="table stack-table">
            <thead>
              <tr>
                <th>Waktu</th>
                <th>Jenis</th>
                <th>Mulai dari</th>
                <th>Hasil</th>
                <th><span className="sr-only">Buka</span></th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const outcome = runOutcome(r, r.status === "running" && isRunDead(r.last_event_at, now));
                return (
                  <tr key={r.id} className="relative max-[1099px]:grid-cols-3">
                    <td className="w-[23%]">
                      <Link href={`/hunt?run=${r.id}`} className="font-semibold after:absolute after:inset-0">{fmtDateTime(r.started_at)}</Link>
                    </td>
                    <td data-label="Jenis" className="w-[19%]">{KIND_NAME[r.kind]}</td>
                    <td data-label="Mulai dari" className="w-[18%]">{ORIGIN_NAME[r.origin]}</td>
                    <td data-label="Hasil"><Chip tone={OUTCOME_TONE[outcome]}>{OUTCOME_NAME[outcome]}</Chip></td>
                    <td className="w-10 max-[1099px]:hidden"><ChevronRight aria-hidden className="ml-auto size-4 text-muted-foreground" /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
