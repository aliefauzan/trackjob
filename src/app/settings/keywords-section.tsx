"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Modal, Toggle } from "@/components/modal";
import { Chip, num, SettingRow } from "@/components/ui";
import type { SearchConfig } from "@/lib/config";
import type { QueryStat } from "@/lib/repo";
import { saveSection } from "./actions";
import { Advanced, ChipList, NumberSelect, Segmented } from "./fields";
import { SettingsFrame, useDraft } from "./frame";
import { extra, isWeakQuery, placeLabel, queryKey, searchProblem } from "./search-config";
import { saveError } from "./sections";

type Query = SearchConfig["queries"][number];
const EMPTY: Query = { keywords: "", location: "Indonesia", enabled: true, remoteOnly: false };

export function KeywordsSection({ initial, stats }: { initial: SearchConfig; stats: QueryStat[] }) {
  const { value: cfg, setValue: set, dirty, base, markSaved, discard } = useDraft("keywords", initial);
  const [edit, setEdit] = useState<{ index: number | null; query: Query } | null>(null);
  const byKey = new Map(stats.map((s) => [s.query, s]));
  const on = cfg.queries.filter((q) => q.enabled).length;
  const setQueries = (fn: (q: Query[]) => Query[]) => set((c) => ({ ...c, queries: fn(c.queries) }));

  return (
    <SettingsFrame
      tab="keywords"
      title="Cari loker apa?"
      sub={on ? `${num(on)} kata kunci nyala` : "Belum ada kata kunci yang nyala, jadi LinkedIn nggak dicek"}
      dirty={dirty}
      onDiscard={discard}
      onSave={async () => {
        const problem = searchProblem(cfg);
        if (problem) return { ok: false, error: problem };
        const res = await saveSection("search", base, cfg);
        if (res.ok) markSaved(cfg, res.value);
        return res.ok ? res : { ok: false, error: saveError("search", res.error) };
      }}
      actions={<button type="button" className="btn" onClick={() => setEdit({ index: null, query: EMPTY })}><Plus aria-hidden className="size-3.5" /> Tambah kata kunci</button>}
    >
      <section className="card overflow-hidden" aria-label="Daftar kata kunci">
        {cfg.queries.length === 0 ? (
          <p className="p-5 text-[15px] text-muted-foreground">Belum ada kata kunci. Tambah satu, misalnya Backend Engineer di Indonesia.</p>
        ) : (
          <table className="table stack-table">
            <thead>
              <tr>
                <th scope="col" className="w-[29%]">Kata kunci</th>
                <th scope="col" className="w-[17%]">Lokasi</th>
                <th scope="col" className="w-[11%]">Ketemu</th>
                <th scope="col" className="w-[11%]">Cocok</th>
                <th scope="col"><span className="sr-only">Catatan</span></th>
                <th scope="col"><span className="sr-only">Nyala dan hapus</span></th>
              </tr>
            </thead>
            <tbody>
              {cfg.queries.map((q, i) => {
                const s = byKey.get(queryKey(q));
                const name = `${q.keywords || "tanpa nama"}, ${placeLabel(q)}`;
                return (
                  <tr key={i} className={`max-[1099px]:grid-cols-[1fr_auto]! max-[1099px]:items-center ${q.enabled ? "" : "text-muted-foreground"}`}>
                    <td className="text-[15px] max-[1099px]:col-auto!">
                      <button type="button" className="min-h-6 text-left font-semibold hover:underline max-md:-my-2 max-md:min-h-10" aria-label={`Ubah ${name}`} onClick={() => setEdit({ index: i, query: q })}>{q.keywords || "Kosong"}</button>
                      {/* Narrow screens: the other columns on one line. */}
                      <div className="text-[14px] leading-5 text-muted-foreground min-[1100px]:hidden">{placeLabel(q)}{s ? `. ${num(s.jobs)} ketemu, ${num(s.good)} cocok` : ""}{s && isWeakQuery(s) && <span className="mt-1 block"><Chip tone="amber">Kurang jalan</Chip></span>}</div>
                    </td>
                    <td className="max-[1099px]:hidden!">{placeLabel(q)}</td>
                    <td className="max-[1099px]:hidden!">{s ? num(s.jobs) : "–"}</td>
                    <td className={`max-[1099px]:hidden! ${s?.good ? "font-semibold text-success" : "text-muted-foreground"}`}>{s ? num(s.good) : "–"}</td>
                    <td className="max-[1099px]:hidden!">{s && isWeakQuery(s) ? <Chip tone="amber">Kurang jalan</Chip> : null}</td>
                    <td>
                      <div className="flex items-center justify-end gap-3.5 max-[1099px]:justify-start">
                        <Toggle label={`Cari ${name}`} on={q.enabled} onChange={(v) => setQueries((qs) => qs.map((x, j) => (j === i ? { ...x, enabled: v } : x)))} />
                        <button type="button" aria-label={`Hapus ${name}`} className="-my-2 -mr-2.5 inline-flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-active hover:text-foreground max-md:size-10" onClick={() => setQueries((qs) => qs.filter((_, j) => j !== i))}>
                          <X aria-hidden className="size-4" strokeWidth={1.8} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <section className="card px-5 py-1.5">
        <SettingRow title="Loker yang diposting" sub={cfg.postedWithinHours ? `Buat LinkedIn dipakai ${cfg.postedWithinHours} jam terakhir, dari Lanjutan` : "Makin pendek, makin sedikit tapi makin baru"}>
          <Segmented label="Loker yang diposting" options={[["day", "24 jam"], ["week", "Seminggu"], ["month", "Sebulan"], ["any", "Semua"]]} value={cfg.postedWithin} onChange={(v) => set((c) => ({ ...c, postedWithin: v }))} />
        </SettingRow>
      </section>

      <QueryDetails queries={cfg.queries} byKey={byKey} />

      <Advanced sub="Kata kunci khusus situs lain dan jumlah halaman">
        <SettingRow title="Kata kunci buat situs Indonesia, web, dan postingan" sub="Kosong berarti pakai kata kunci di atas">
          <div className="w-full"><ChipList label="Kata kunci buat situs Indonesia, web, dan postingan" add="Tambah kata" value={cfg.extraSources.keywords} onChange={(v) => set((c) => extra(c, { keywords: v }))} /></div>
        </SettingRow>
        <SettingRow title="Kata kunci buat remote luar negeri" sub="Judul atau tag-nya harus ada salah satu kata ini. Kosong berarti pakai kata kunci di atas">
          <div className="w-full"><ChipList label="Kata kunci buat remote luar negeri" add="Tambah kata" value={cfg.remoteBoards.keywords} onChange={(v) => set((c) => ({ ...c, remoteBoards: { ...c.remoteBoards, keywords: v } }))} /></div>
        </SettingRow>
        <SettingRow title="Halaman LinkedIn per kata kunci" sub="Satu halaman isinya 10 loker">
          <NumberSelect label="Halaman LinkedIn per kata kunci" values={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]} text={(n) => `${n} halaman`} value={cfg.maxPagesPerQuery} onChange={(v) => set((c) => ({ ...c, maxPagesPerQuery: v }))} />
        </SettingRow>
        <SettingRow title="LinkedIn lebih pendek dari 24 jam" sub="Kalau diisi, ini yang dipakai buat LinkedIn">
          <NumberSelect label="LinkedIn lebih pendek dari 24 jam" className="w-[160px]" values={[0, 1, 3, 6, 12]} text={(n) => (n ? `${n} jam terakhir` : "Nggak dipakai")} value={cfg.postedWithinHours ?? 0} onChange={(v) => set((c) => ({ ...c, postedWithinHours: v || undefined }))} />
        </SettingRow>
      </Advanced>

      <Modal
        open={edit != null}
        onClose={() => setEdit(null)}
        title={edit?.index == null ? "Tambah kata kunci" : "Ubah kata kunci"}
        footer={<><button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>Batal</button><button type="submit" form="query-form" className="btn btn-primary">{edit?.index == null ? "Tambah" : "Ubah"}</button></>}
      >
        {edit && (
          <form id="query-form" className="space-y-4" onSubmit={(e) => {
            e.preventDefault();
            const q = { ...edit.query, keywords: edit.query.keywords.trim(), location: edit.query.location.trim() };
            setQueries((qs) => (edit.index == null ? [...qs, q] : qs.map((x, j) => (j === edit.index ? q : x))));
            setEdit(null);
          }}>
            <label className="block"><span className="label">Kata kunci</span>
              <input className="input" autoFocus required pattern=".*\S.*" placeholder="Backend Engineer" value={edit.query.keywords} onChange={(e) => setEdit({ ...edit, query: { ...edit.query, keywords: e.target.value } })} />
            </label>
            <label className="block"><span className="label">Lokasi</span>
              <input className="input" placeholder="Indonesia" value={edit.query.location} onChange={(e) => setEdit({ ...edit, query: { ...edit.query, location: e.target.value } })} />
              <span className="mt-1.5 block text-[13px] leading-[18px] text-muted-foreground">Buat luar negeri tulis nama Inggrisnya: Worldwide, Singapore, Australia.</span>
            </label>
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-[15px] font-semibold">Remote aja</div>
                <div className="text-[14px] text-muted-foreground">Nyalain buat loker luar negeri yang bisa dikerjain dari sini</div>
              </div>
              <Toggle label="Remote aja" on={edit.query.remoteOnly} onChange={(v) => setEdit({ ...edit, query: { ...edit.query, remoteOnly: v } })} />
            </div>
          </form>
        )}
      </Modal>
    </SettingsFrame>
  );
}

function QueryDetails({ queries, byKey }: { queries: Query[]; byKey: Map<string, QueryStat> }) {
  const rows = queries.flatMap((q) => byKey.get(queryKey(q)) ?? []);
  if (!rows.length) return null;
  return (
    <Advanced title="Lihat rincian" sub="Hasil tiap kata kunci sampai sekarang">
      <p className="py-3.5 text-[14px] leading-5 text-muted-foreground">Kurang jalan artinya sudah 8 loker atau lebih dinilai, nggak ada yang cocok, dan rata-ratanya di bawah 35%. Coba matiin atau ganti katanya.</p>
      <table className="table stack-table -mx-5 w-[calc(100%+2.5rem)] border-t border-border">
        <caption className="sr-only">Hasil per kata kunci</caption>
        <thead><tr>{["Kata kunci", "Ketemu", "Dilewati", "Dinilai", "Rata-rata", "Tertinggi", "Cocok"].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((s, i) => (
            <tr key={i}>
              <td className="font-semibold">{s.query.replace(" @ ", ", ").replace("Worldwide", "Seluruh dunia").replace(" (remote)", ", remote")}</td>
              <td data-label="Ketemu">{num(s.jobs)}</td>
              <td data-label="Dilewati">{num(s.skipped)}</td>
              <td data-label="Dinilai">{num(s.scored)}</td>
              <td data-label="Rata-rata">{s.avgScore == null ? "–" : `${s.avgScore}%`}</td>
              <td data-label="Tertinggi">{s.maxScore == null ? "–" : `${s.maxScore}%`}</td>
              <td data-label="Cocok" className={s.good ? "font-semibold text-success" : "text-muted-foreground"}>{num(s.good)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Advanced>
  );
}
