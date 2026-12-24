import { Check, ChevronDown, CircleX, ExternalLink, Plus, Search, Star } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { setJobStage, setStar } from "@/app/actions";
import { ApplyButton } from "@/components/apply-button";
import { ActionButton, TaskButton } from "@/components/client";
import { Popover, POPOVER_ITEM } from "@/components/popover";
import { Banner, CompanyLogo, EmptyState, num, PageHead, Score, StageBadge, Tabs } from "@/components/ui";
import { appliedRoleKeys, bestMatches, fitFor, hiddenTwins } from "@/lib/best-matches";
import { sourceLabel } from "@/lib/config";
import { FIRST_DIR, readQuery, readSort, SORT_KEYS, sortJobs, type SortKey } from "@/lib/job-sort";
import { pay, place, skipReason } from "@/lib/job-text";
import { NO_FIT, type QuickFit } from "@/lib/quick-fit";
import { activeRun } from "@/lib/hunt/store";
import * as repo from "@/lib/repo";
import { roleKey } from "@/lib/role-key";
import type { Twin } from "@/lib/same-vacancy";
import { failureReason, taskFailed } from "@/lib/task-failure";
import type { JobRow, Stage } from "@/lib/types";

/** `main: false` = no pill of its own; reached from the sort menu and from old links. */
const TABS: { key: string; label: string; main?: false; stages?: Stage[] }[] = [
  { key: "matches", label: "Cocok" },
  { key: "new", label: "Belum dicek", stages: ["new", "shortlisted"] },
  { key: "saved", label: "Disimpan" },
  { key: "skipped", label: "Dilewati", stages: ["skipped"] },
  { key: "ready", label: "Siap dikirim", main: false, stages: ["ready"] },
  { key: "all", label: "Semua loker", main: false },
];

const SORT_LABEL: [SortKey, string][] = [
  ["score", "paling cocok"],
  ["posted", "terbaru"],
  ["salary", "gaji"],
  ["title", "nama posisi"],
  ["source", "situs"],
];
const DIR_LABEL: Record<string, [asc: string, desc: string]> = {
  score: ["paling nggak cocok", "paling cocok"],
  posted: ["terlama", "terbaru"],
  salary: ["gaji terendah", "gaji tertinggi"],
  title: ["posisi A ke Z", "posisi Z ke A"],
  source: ["situs A ke Z", "situs Z ke A"],
};

export const metadata = { title: "Loker" };

// Each row renders several server-action buttons; 50 rows keeps a page under ~1.5 s even in dev.
const PAGE_SIZE = 50;
/** The `score` task without job ids rates at most this many new jobs (lib/pipeline.ts). */
const RATE_BATCH = 200;

type Row = JobRow & { fit: QuickFit; rank: number; repost?: boolean };

export default async function JobsPage({ searchParams }: PageProps<"/jobs">) {
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.tab) ?? TABS[0];
  const q = readQuery(sp.q);
  // A chosen sort runs in memory; with none, keep the default order (saved first, then best match).
  const sorted = typeof sp.sort === "string" && (SORT_KEYS as readonly string[]).includes(sp.sort);
  const { key: sortKey, dir, then } = readSort(sp, "score");
  const page = Math.max(1, Number.parseInt(String(sp.page ?? "1"), 10) || 1);
  const [listed, matches, allMatches, counts, unscoredJobs, fit, applied, twins, lastRating] = await Promise.all([
    tab.key === "matches" ? Promise.resolve([]) : repo.listJobs({ stages: tab.stages, starredOnly: tab.key === "saved", q: q || undefined, sort: "score", limit: null }),
    // No argument without a search: cache() then shares the work with the layout.
    q ? bestMatches(q) : bestMatches(),
    bestMatches(),
    repo.stageCounts(),
    repo.listJobs({ stages: ["new"], unscoredOnly: true, limit: 1000 }),
    fitFor(),
    appliedRoleKeys(),
    hiddenTwins(),
    repo.lastTask("score"),
  ]);
  const ratingFailed = lastRating && taskFailed(lastRating) ? failureReason(lastRating.error ?? (await repo.lastScoringError())) : null;
  const matchIds = new Set(matches.jobs.map((j) => j.id));
  // Belum dicek = every undecided job that is not already a match; best estimate first.
  const ranked: Row[] =
    tab.key === "matches"
      ? matches.jobs
      : listed
          .filter((j) => tab.key !== "new" || (!matchIds.has(j.id) && !twins.has(j.id)))
          .map((j) => {
            // Skipped rows never show an estimate; don't spend time computing one.
            if (j.stage === "skipped") return { ...j, fit: NO_FIT, rank: j.score ?? -2 };
            // Only an unrated job shows its estimate, and reading thousands of ads for the others is slow.
            const f = j.score == null ? fit(j) : NO_FIT;
            // A repost of a role you already applied to is not a lead: say so and sink it.
            if (["new", "shortlisted"].includes(j.stage) && applied.has(roleKey(j))) return { ...j, fit: f, rank: -1, repost: true };
            return { ...j, fit: f, rank: j.score ?? f.score };
          })
          .sort((a, b) => (tab.key === "new" ? Number(b.starred) - Number(a.starred) || b.rank - a.rank : 0));
  const all = sorted || then ? sortJobs(ranked, sortKey, dir, then) : ranked;
  const pages = Math.max(1, Math.ceil(all.length / PAGE_SIZE));
  const current = Math.min(page, pages);
  const copies = [...twins.values()];
  const jobs = all.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  const skipNotes = await repo.skipNotes(jobs.filter((j) => j.stage === "skipped" && !j.filter_reason).map((j) => j.id));

  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const tabCount: Record<string, number | undefined> = {
    matches: allMatches.jobs.length,
    new: counts.new + counts.shortlisted - allMatches.jobs.length - twins.size,
    skipped: counts.skipped,
    ready: counts.ready,
    all: total,
  };

  // null in a patch drops that parameter.
  const href = (patch: Record<string, string | null>) => {
    const base: Record<string, string> = { tab: tab.key, ...(q ? { q } : {}), ...(sorted ? { sort: sortKey, dir } : {}), ...(then ? { then: then.key, thenDir: then.dir } : {}) };
    for (const [k, v] of Object.entries(patch)) if (v == null) delete base[k]; else base[k] = v;
    // A second sort on the same column as the first means nothing.
    if (base.then && base.then === (base.sort ?? "score")) {
      delete base.then;
      delete base.thenDir;
    }
    return `/jobs?${new URLSearchParams(base)}`;
  };

  const hunt = (
    <Link href="/hunt" className="btn btn-glow max-md:size-[42px] max-md:px-0">
      <Search aria-hidden className="size-[17px] md:hidden" />
      <span className="max-md:sr-only">Cari loker baru</span>
    </Link>
  );
  const add = (
    <Link href="/jobs/new" className="btn max-md:hidden">
      <Plus aria-hidden className="size-3.5" /> Tambah loker
    </Link>
  );

  if (total === 0) {
    const hunting = (await activeRun()) != null;
    return (
      <>
        <PageHead title="Loker" sub="Belum ada loker" actions={add} />
        <EmptyState icon={<Search />} title={hunting ? "Lagi nyari loker" : "Belum ada loker"} action={<Link href="/hunt" className="btn btn-glow btn-lg">{hunting ? "Lihat pencarian" : "Cari loker baru"}</Link>}>
          {hunting ? "Yang ketemu langsung muncul di sini. Lo boleh tutup halaman ini." : "Klik cari, nanti TrackJob ngecek semua situs yang lo pilih. Biasanya sekitar setengah jam."}
        </EmptyState>
        <AddOnPhone />
      </>
    );
  }

  const n = num(all.length);
  const [title, sub] = q
    ? [`${n} loker buat “${q}”`, `Di ${tab.label}`]
    : ({
        matches: [<>{n} loker cocok<span className="max-md:hidden"> sama CV lo</span></>, sorted ? `Urut dari ${DIR_LABEL[sortKey][dir === "asc" ? 0 : 1]}` : "Yang paling cocok ada di atas"],
        new: [`${n} loker belum lo putusin`, "Nilainya di bawah batas cocok, atau belum dinilai AI. Angka ± baru perkiraan dari kata kunci"],
        saved: [`${n} loker lo simpan`, "Klik bintang di loker mana pun buat nyimpen"],
        skipped: [`${n} loker dilewati`, "Dibuang otomatis oleh saringan lo, atau lo lewati sendiri"],
        ready: [`${n} loker siap dikirim`, "CV-nya sudah ada, tinggal lo kirim"],
        all: [`${n} loker ketemu sejauh ini`, "Semua tahap, dari yang baru sampai yang ditolak"],
      } as Record<string, [ReactNode, string]>)[tab.key];

  // On Cocok, only the estimates on screen (search applied) need the AI; on Belum dicek, everything unrated.
  const toRate = tab.key === "matches" ? matches.jobs.filter((j) => j.score == null).map((j) => j.id) : [];
  const rateCount = tab.key === "matches" ? toRate.length : tab.key === "new" && !q ? unscoredJobs.length : 0;
  const batch = tab.key === "matches" ? rateCount : Math.min(rateCount, RATE_BATCH);

  return (
    <>
      <PageHead title={title} sub={sub} actions={<>{add}{hunt}</>} />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="max-md:[&_a]:px-2.5 max-md:[&_span]:hidden">
          <Tabs
            label="Saringan loker"
            items={TABS.filter((t) => t.main !== false || t.key === tab.key).map((t) => ({ href: href({ tab: t.key }), label: t.label, count: t.key === "saved" ? undefined : tabCount[t.key], active: t.key === tab.key }))}
          />
        </div>
        <div className="flex min-w-0 flex-1 basis-[22rem] items-center justify-end gap-2">
          <form action="/jobs" role="search" className="relative min-w-0 flex-1 md:max-w-60">
            <input type="hidden" name="tab" value={tab.key} />
            {sorted && <input type="hidden" name="sort" value={sortKey} />}
            {sorted && <input type="hidden" name="dir" value={dir} />}
            {then && <input type="hidden" name="then" value={then.key} />}
            {then && <input type="hidden" name="thenDir" value={then.dir} />}
            <Search aria-hidden className="pointer-events-none absolute top-3 left-3.5 size-4 text-muted-foreground" />
            <input key={q} type="search" name="q" defaultValue={q} placeholder="Cari posisi atau perusahaan" aria-label="Cari posisi, perusahaan, atau lokasi" className="input pl-9" />
          </form>
          <Popover
            className="btn btn-lg"
            trigger={<><ChevronDown aria-hidden className="size-3.5" /><span className="max-md:hidden">Urut: {DIR_LABEL[sorted ? sortKey : "score"]?.[dir === "asc" ? 0 : 1] ?? "paling cocok"}</span><span className="md:hidden">Urut</span></>}
          >
            <MenuGroup title="Urutkan">
              {SORT_LABEL.map(([key, label]) => {
                const on = (sorted ? sortKey : "score") === key;
                const next = on ? (dir === "asc" ? "desc" : "asc") : FIRST_DIR[key];
                return (
                  <Link key={key} href={href({ sort: key, dir: next })} scroll={false} aria-current={on ? "true" : undefined} className={POPOVER_ITEM}>
                    <span className="flex-1 first-letter:uppercase">{on ? DIR_LABEL[key][dir === "asc" ? 0 : 1] : label}</span>
                    {on && <span className="text-[13px] font-normal text-muted-foreground">balik urutan</span>}
                    {on && <Check aria-hidden className="size-4" />}
                  </Link>
                );
              })}
            </MenuGroup>
            <MenuGroup title="Kalau sama, lalu">
              {SORT_LABEL.filter(([key]) => key !== sortKey).map(([key, label]) => {
                const on = then?.key === key;
                const next = on ? (then.dir === "asc" ? "desc" : "asc") : FIRST_DIR[key];
                return (
                  <Link key={key} href={href({ sort: sortKey, dir, then: key, thenDir: next })} scroll={false} aria-current={on ? "true" : undefined} className={POPOVER_ITEM}>
                    <span className="flex-1 first-letter:uppercase">{on ? DIR_LABEL[key][then.dir === "asc" ? 0 : 1] : label}</span>
                    {on && <Check aria-hidden className="size-4" />}
                  </Link>
                );
              })}
              {then && <Link href={href({ then: null, thenDir: null })} scroll={false} className={`${POPOVER_ITEM} text-muted-foreground`}>Hapus urutan kedua</Link>}
            </MenuGroup>
            <MenuGroup title="Tampilkan">
              {TABS.filter((t) => t.main === false).map((t) => (
                <Link key={t.key} href={href({ tab: t.key })} aria-current={t.key === tab.key ? "true" : undefined} className={POPOVER_ITEM}>
                  <span className="flex-1">{t.label}</span>
                  <span className="text-[13px] font-normal text-muted-foreground">{num(tabCount[t.key] ?? 0)}</span>
                </Link>
              ))}
            </MenuGroup>
          </Popover>
        </div>
      </div>

      {rateCount > 0 && (
        <div className="mb-5">
          <Banner
            tone={ratingFailed ? "red" : "amber"}
            title={ratingFailed ? `Penilaian terakhir gagal: ${ratingFailed}` : tab.key === "matches" ? `${num(rateCount)} loker di sini baru perkiraan, belum dinilai AI.` : `${num(rateCount)} loker siap dinilai. AI membandingkan isi loker sama CV lo.`}
            action={
              <TaskButton type="score" payload={tab.key === "matches" ? { jobIds: toRate } : undefined} className="btn btn-primary">
                {ratingFailed ? "Coba lagi" : `Nilai ${num(batch)} loker`}
              </TaskButton>
            }
          />
        </div>
      )}

      {jobs.length === 0 ? (
        <EmptyState
          icon={q ? <CircleX /> : <Search />}
          title={q ? "Nggak ketemu" : tab.key === "matches" ? "Belum ada yang cocok" : tab.key === "saved" ? "Belum ada yang disimpan" : "Kosong di sini"}
          action={q ? <Link href={`/jobs?tab=${tab.key}`} className="btn btn-primary btn-lg">Hapus pencarian</Link> : tab.key === "matches" ? <Link href="/jobs?tab=new" className="btn btn-primary btn-lg">Lihat yang belum dicek</Link> : undefined}
        >
          {q
            ? "Coba kata lain, atau cari di tab sebelah."
            : tab.key === "matches"
              ? `Loker masuk sini kalau nilai AI-nya minimal ${matches.min}%, atau perkiraannya minimal ${matches.estimateMin}%. Batasnya bisa diubah di Pengaturan.`
              : tab.key === "saved"
                ? "Klik bintang di loker yang mau lo liat lagi nanti."
                : "Coba saringan yang lain."}
        </EmptyState>
      ) : (
        <div className="min-[1100px]:overflow-hidden min-[1100px]:rounded-2xl min-[1100px]:border min-[1100px]:border-border min-[1100px]:bg-card">
          <div aria-hidden className={`${tab.key === "skipped" ? SKIP_GRID : ROW_GRID} hidden border-b border-border px-5 py-[13px] text-[14px] leading-5 text-muted-foreground min-[1100px]:grid`}>
            <span>Loker</span><span>Lokasi</span><span>Gaji</span><span>{tab.key === "skipped" ? "Alasan" : "Cocok"}</span><span />
          </div>
          <ul aria-label={tab.label} className="max-[1099px]:grid max-[1099px]:gap-3 md:max-[1099px]:grid-cols-2">
            {jobs.map((j) => <JobItem key={j.id} job={j} tab={tab.key} copies={["matches", "new"].includes(tab.key) ? copies.filter((c) => c.shownId === j.id) : []} reason={j.stage === "skipped" ? skipReason(j.filter_reason ?? skipNotes.get(j.id)) : null} />)}
          </ul>
        </div>
      )}

      {pages > 1 && (
        <nav className="mt-4 flex flex-wrap items-center justify-between gap-3 text-[14px] text-muted-foreground" aria-label="Halaman">
          <span>{num((current - 1) * PAGE_SIZE + 1)} sampai {num(Math.min(current * PAGE_SIZE, all.length))} dari {n}</span>
          <span className="flex items-center gap-2">
            {current > 1 && <Link href={href({ page: String(current - 1) })} className="btn">Sebelumnya</Link>}
            <span className="px-1">Halaman {num(current)} dari {num(pages)}</span>
            {current < pages && <Link href={href({ page: String(current + 1) })} className="btn">Berikutnya</Link>}
          </span>
        </nav>
      )}
      <AddOnPhone />
    </>
  );
}

const GRID = "min-[1100px]:items-center min-[1100px]:gap-x-4";
const ROW_GRID = `${GRID} min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,9.5rem)_minmax(0,11.5rem)_5rem_13.75rem]`;
/** Dilewati: room for the reason, one button instead of two. */
const SKIP_GRID = `${GRID} min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,9rem)_minmax(0,10rem)_minmax(0,13rem)_10rem]`;

/** One job: a table row on wide screens, a card on narrow ones. */
function JobItem({ job: j, tab, copies, reason: why }: { job: Row; tab: string; copies: Twin[]; reason: string | null }) {
  // Only Dilewati has a column for it; elsewhere it goes next to the stage.
  const reason = tab === "skipped" ? why : null;
  const at = `${j.title} di ${j.company}`;
  const where = place(j.location, true);
  const salary = pay(j.salary);
  const open = ["new", "shortlisted"].includes(j.stage);
  return (
    <li className={`relative max-[1099px]:[overflow-wrap:anywhere] max-[1099px]:rounded-2xl max-[1099px]:border max-[1099px]:border-border max-[1099px]:bg-card max-[1099px]:flex max-[1099px]:flex-col max-[1099px]:p-4 min-[1100px]:grid min-[1100px]:border-b min-[1100px]:border-border min-[1100px]:px-5 min-[1100px]:py-[15px] min-[1100px]:last:border-b-0 min-[1100px]:hover:bg-hover/60 ${tab === "skipped" ? SKIP_GRID : ROW_GRID}`}>
      <div className="flex min-w-0 items-center gap-3.5">
        <CompanyLogo src={j.company_logo} name={j.company} size={42} />
        <div className="min-w-0 flex-1">
          <Link href={`/jobs/${j.id}`} className="title-link line-clamp-2 text-[15px] leading-[21px] max-[1099px]:after:absolute max-[1099px]:after:inset-0">{j.title}</Link>
          <p className="line-clamp-1 text-[14px] leading-5 text-muted-foreground">{j.company}</p>
          {copies.length > 0 && (
            <p className="relative text-[13px] leading-5 text-muted-foreground">
              Ada juga di {copies.map((c, i) => <Fragment key={c.id}>{i > 0 && ", "}<Link href={`/jobs/${c.id}`} className="underline underline-offset-2 hover:text-foreground">{sourceLabel(c.source)}</Link></Fragment>)}
            </p>
          )}
          {(j.repost || ((tab === "all" || tab === "saved") && !open)) && (
            <div className="mt-1.5">{j.repost ? <span className="badge">Posisi ini udah pernah lo lamar</span> : <StageBadge stage={j.stage} />}{!reason && why && <span className="ml-2 text-[13px] text-muted-foreground">{why}</span>}</div>
          )}
        </div>
        {!reason && <span className="min-[1100px]:hidden"><Match job={j} /></span>}
      </div>
      <div className="mt-3 flex items-center gap-2 text-[14px] leading-5 min-[1100px]:contents">
        <p className="min-w-0 max-[1099px]:line-clamp-2 max-[1099px]:flex-1 min-[1100px]:hidden">{[where ?? "Lokasi nggak ditulis", salary ?? "gaji nggak ditulis"].join(", ")}{reason && <span className="block text-muted-foreground">{reason}</span>}</p>
        <span className={`line-clamp-2 max-[1099px]:hidden ${where ? "" : "text-muted-foreground"}`} title={j.location ?? undefined}>{where ?? "Nggak ditulis"}</span>
        <span className={`line-clamp-2 max-[1099px]:hidden ${salary ? "" : "text-muted-foreground"}`} title={salary ?? undefined}>{salary ?? "Nggak ditulis"}</span>
        <span className={`max-[1099px]:hidden ${reason ? "line-clamp-2" : ""}`} title={reason ?? undefined}>{reason ?? <Match job={j} />}</span>
        <div className="relative flex shrink-0 items-center justify-end gap-0.5 min-[1100px]:hidden"><RowIcons job={j} at={at} /></div>
      </div>
      <div className="relative mt-3 flex items-center justify-end gap-2 max-[1099px]:mt-auto max-[1099px]:pt-3 min-[1100px]:mt-0">
        <span className="flex items-center max-[1099px]:hidden"><RowIcons job={j} at={at} /></span>
        <RowButtons job={j} at={at} open={open} />
      </div>
    </li>
  );
}

function Match({ job: j }: { job: Row }) {
  return j.score == null && (j.stage === "skipped" || j.rank < 0) ? <span className="text-muted-foreground" title="Belum dinilai">–</span> : <Score value={j.score ?? j.fit.score} estimate={j.score == null} />;
}

const ICON_BTN = "btn btn-ghost btn-icon max-md:h-10 max-md:w-10 min-[1100px]:w-[30px]";

function RowIcons({ job: j, at }: { job: Row; at: string }) {
  return (
    <>
      {j.url && <a href={j.url} target="_blank" rel="noreferrer" className={ICON_BTN} aria-label={`Buka iklan aslinya: ${at} (tab baru)`} title="Buka iklan aslinya"><ExternalLink aria-hidden className="size-4" strokeWidth={1.7} /></a>}
      <ActionButton action={setStar.bind(null, j.id, !j.starred)} className={ICON_BTN} label={`Simpan ${at}`} pressed={!!j.starred}>
        <Star aria-hidden className={`size-4 ${j.starred ? "fill-amber-400 text-amber-500" : ""}`} strokeWidth={1.7} />
      </ActionButton>
    </>
  );
}

function RowButtons({ job: j, at, open }: { job: Row; at: string; open: boolean }) {
  const size = "min-w-[71px] max-[1099px]:h-10 max-[1099px]:w-full max-[1099px]:text-[14px]";
  return (
    <div className="flex items-center gap-2 max-[1099px]:grid max-[1099px]:w-full max-[1099px]:auto-cols-fr max-[1099px]:grid-flow-col">
      {(open || j.stage === "ready") && (
        <ActionButton action={setJobStage.bind(null, j.id, "skipped", "Skipped manually", j.stage)} className={`btn ${size}`} label={`Lewati ${at}`}>Lewati</ActionButton>
      )}
      {j.stage === "skipped" && !j.applied_at && <ActionButton action={setJobStage.bind(null, j.id, "new", "Restored", j.stage)} className={`btn ${size}`} label={`Balikin ${at}`}>Balikin</ActionButton>}
      {open && (j.score != null
        ? <ApplyButton job={{ id: j.id, title: j.title, company: j.company, score: j.score }} className={`btn btn-primary ${size}`} />
        : <TaskButton type="score" payload={{ jobIds: [j.id] }} className={`btn btn-primary ${size}`} label={`Nilai ${at}`}>Nilai</TaskButton>)}
      {j.stage === "ready" && <Link href="/lamaran/kirim" className={`btn btn-primary ${size}`} aria-label={`Kirim lamaran ${at}`}>Kirim</Link>}
      {!open && j.stage !== "ready" && (j.stage !== "skipped" || j.applied_at) && <Link href={`/jobs/${j.id}`} className={`btn ${size}`} aria-label={`Buka ${at}`}>Buka</Link>}
    </div>
  );
}

function MenuGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="border-t border-border py-1.5 first:border-t-0 first:pt-0 last:pb-0">
      <p aria-hidden className="px-3 py-1 text-[12px] leading-4 text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

const AddOnPhone = () => (
  <p className="mt-6 text-center md:hidden">
    <Link href="/jobs/new" className="quiet-link"><Plus aria-hidden className="size-3.5" /> Tambah loker sendiri</Link>
  </p>
);
