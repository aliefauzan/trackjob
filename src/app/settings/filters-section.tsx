"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { refilterExisting } from "@/app/actions";
import { Modal, Toggle } from "@/components/modal";
import { num, SettingRow } from "@/components/ui";
import type { SearchConfig, SeniorityKey } from "@/lib/config";
import { saveSection, skipStale } from "./actions";
import { AddFrom, Advanced, CardSection, ChipList, NumberSelect, Pills, RemovableChip, Rows } from "./fields";
import { exampleText } from "./filter-reason";
import { SettingsFrame, useDraft } from "./frame";
import { saveError } from "./sections";

const LEVELS: [SeniorityKey, string][] = [["internship", "Magang"], ["entry", "Entry"], ["associate", "Associate"], ["mid_senior", "Mid-senior"], ["director", "Director"], ["executive", "Executive"]];

export function FiltersSection({ initial, staleCount, staleDays }: { initial: SearchConfig; staleCount: number; staleDays: number }) {
  const { value: cfg, setValue: set, dirty, base, markSaved, discard } = useDraft("filters", initial);
  const patch = (p: Partial<SearchConfig>) => set((c) => ({ ...c, ...p }));
  const remote = (p: Partial<SearchConfig["remoteBoards"]>) => set((c) => ({ ...c, remoteBoards: { ...c.remoteBoards, ...p } }));
  const levels = new Map(LEVELS);

  return (
    <SettingsFrame
      tab="filters"
      title="Loker apa yang dibuang?"
      sub="Dibuang sebelum dinilai AI, biar hemat dan daftarnya tetap relevan"
      dirty={dirty}
      onDiscard={discard}
      onSave={async () => {
        const res = await saveSection("search", base, cfg);
        if (res.ok) markSaved(cfg, res.value);
        return res.ok ? res : { ok: false, error: saveError("search", res.error) };
      }}
    >
      <CardSection title="Buang kalau judulnya ada kata">
        <div className="mt-3"><ChipList label="Kata di judul yang dibuang" add="Tambah kata" placeholder="Senior, Lead" value={cfg.excludeTitleKeywords} onChange={(v) => patch({ excludeTitleKeywords: v })} /></div>
      </CardSection>

      <CardSection title="Buang level ini">
        <ul aria-label="Level yang dibuang" className="mt-3 flex flex-wrap items-center gap-[7px]">
          {cfg.excludeSeniority.map((k) => <RemovableChip key={k} name={levels.get(k) ?? k} onRemove={() => patch({ excludeSeniority: cfg.excludeSeniority.filter((x) => x !== k) })}>{levels.get(k) ?? k}</RemovableChip>)}
          <AddFrom label="Tambah level" options={LEVELS.filter(([k]) => !cfg.excludeSeniority.includes(k))} onAdd={(v) => patch({ excludeSeniority: [...cfg.excludeSeniority, v as SeniorityKey] })} />
        </ul>
      </CardSection>

      <div className="grid items-stretch gap-3.5 lg:grid-cols-3">
        <CardSection title="Buang perusahaan ini" sub={cfg.excludeCompanies.length ? undefined : "Belum ada"}>
          <div className="mt-3"><ChipList label="Perusahaan yang dibuang" add="Tambah perusahaan" value={cfg.excludeCompanies} onChange={(v) => patch({ excludeCompanies: v })} /></div>
        </CardSection>
        <CardSection title="Buang kalau isinya ada kata" sub={cfg.excludeDescriptionKeywords.length ? undefined : "Belum ada"}>
          <div className="mt-3"><ChipList label="Kata di isi loker yang dibuang" add="Tambah kata" value={cfg.excludeDescriptionKeywords} onChange={(v) => patch({ excludeDescriptionKeywords: v })} /></div>
        </CardSection>
        <CardSection title="Wajib ada salah satu kata" sub={cfg.requireAnyKeywords.length ? undefined : "Kosong berarti semua boleh"}>
          <div className="mt-3"><ChipList label="Kata yang wajib ada" add="Tambah kata" value={cfg.requireAnyKeywords} onChange={(v) => patch({ requireAnyKeywords: v })} /></div>
        </CardSection>
      </div>

      <CardSection title="Batas lain">
        <Rows>
          <SettingRow title="Pengalaman maksimal yang diminta" sub={cfg.maxYearsRequired ? "Loker yang minta lebih dari ini dibuang" : "Sekarang nggak dibatasi"}>
            <NumberSelect label="Pengalaman maksimal yang diminta" values={Array.from({ length: 16 }, (_, i) => i)} text={(n) => (n ? `${n} tahun` : "Semua")} value={cfg.maxYearsRequired} onChange={(v) => patch({ maxYearsRequired: v })} />
          </SettingRow>
          <SettingRow title="Umur loker maksimal" sub={cfg.maxJobAgeDays ? "Yang lebih lama dilewati tiap pencarian. Yang lo bintangin aman" : "Sekarang nggak dibatasi"}>
            <NumberSelect label="Umur loker maksimal" values={[0, 1, 3, 7, 14, 30, 60, 90]} text={(n) => (n ? `${n} hari` : "Semua")} value={cfg.maxJobAgeDays} onChange={(v) => patch({ maxJobAgeDays: v })} />
          </SettingRow>
          <SettingRow title="Buang loker remote yang khusus negara lain" sub="Misalnya “USA only”">
            <Toggle label="Buang loker remote yang khusus negara lain" on={cfg.remoteBoards.regionFilter} onChange={(v) => remote({ regionFilter: v })} />
          </SettingRow>
          <SettingRow title="Cuma tampilkan Easy Apply" sub="Hanya buat LinkedIn">
            <Toggle label="Cuma tampilkan Easy Apply" on={cfg.easyApplyOnly} onChange={(v) => patch({ easyApplyOnly: v })} />
          </SettingRow>
        </Rows>
      </CardSection>

      <Advanced sub="Saringan pencarian LinkedIn dan wilayah remote">
        <SettingRow title="Cara kerja" sub="Hanya buat LinkedIn. Kosong berarti semua">
          <Pills label="Cara kerja" options={[["onsite", "Di kantor"], ["hybrid", "Hybrid"], ["remote", "Remote"]]} value={cfg.workplace} onChange={(v) => patch({ workplace: v as SearchConfig["workplace"] })} />
        </SettingRow>
        <SettingRow title="Level yang dicari" sub="Hanya buat LinkedIn. Kosong berarti semua">
          <Pills label="Level yang dicari" options={LEVELS} value={cfg.experienceLevels} onChange={(v) => patch({ experienceLevels: v as SearchConfig["experienceLevels"] })} />
        </SettingRow>
        <SettingRow title="Jenis kerja" sub="Hanya buat LinkedIn. Kosong berarti semua">
          <Pills label="Jenis kerja" options={[["full_time", "Penuh waktu"], ["part_time", "Paruh waktu"], ["contract", "Kontrak"], ["temporary", "Sementara"], ["internship", "Magang"]]} value={cfg.jobTypes} onChange={(v) => patch({ jobTypes: v as SearchConfig["jobTypes"] })} />
        </SettingRow>
        <SettingRow title="Wilayah remote yang boleh" sub={cfg.remoteBoards.regionFilter ? "Loker remote disimpan kalau lokasinya nyebut salah satu ini, atau nggak nyebut apa-apa" : "Nggak dipakai selama saringan negara lain mati"}>
          <div className="w-full"><ChipList label="Wilayah remote yang boleh" add="Tambah wilayah" value={cfg.remoteBoards.regionKeywords} onChange={(v) => remote({ regionKeywords: v })} /></div>
        </SettingRow>
      </Advanced>

      <section className="card px-5 py-1.5">
        <Refilter dirty={dirty} />
        <Stale count={staleCount} days={staleDays} />
      </section>
    </SettingsFrame>
  );
}

/** Run the saved filters over jobs that are still new. Shows what would go before anything moves. */
function Refilter({ dirty }: { dirty: boolean }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<{ skipped: number; examples: string[]; applied: boolean } | null>(null);
  const [error, setError] = useState("");
  const run = (dry: boolean) => start(async () => {
    setError("");
    try {
      setRes({ ...(await refilterExisting(dry)), applied: !dry });
    } catch {
      setError("Gagal ngecek loker. Coba lagi.");
    }
  });
  return (
    <>
      <SettingRow title="Pakai saringan ini ke loker yang sudah masuk" sub={dirty ? "Simpan dulu, yang dipakai saringan yang tersimpan" : "Cuma loker yang belum lo cek"}>
        <button type="button" className="btn" disabled={pending || dirty} onClick={() => run(true)}>
          {pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Cek dulu
        </button>
      </SettingRow>
      {error && <p role="alert" className="pb-3.5 text-[14px] text-destructive">{error}</p>}
      <Modal
        open={res != null}
        onClose={() => setRes(null)}
        title={!res ? "" : res.applied ? `${num(res.skipped)} loker dilewati` : res.skipped ? `${num(res.skipped)} loker bakal dilewati` : "Nggak ada yang perlu dilewati"}
        sub={!res ? undefined : res.applied ? "Bisa lo balikin kapan aja dari daftar Dilewati." : res.skipped ? "Contohnya:" : "Semua loker yang belum lo cek lolos saringan."}
        footer={
          res && !res.applied && res.skipped > 0 ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setRes(null)}>Batal</button>
              <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(false)}>{pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Lewati {num(res.skipped)} loker</button>
            </>
          ) : <button type="button" className="btn btn-primary" onClick={() => setRes(null)}>Oke</button>
        }
      >
        {res && !res.applied && res.examples.length > 0 && (
          <ul className="space-y-2 text-[14px] leading-5">{res.examples.map((e) => <li key={e} className="[overflow-wrap:anywhere]">{exampleText(e)}</li>)}</ul>
        )}
      </Modal>
    </>
  );
}

function Stale({ count, days }: { count: number; days: number }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <>
      <SettingRow title="Lewati loker lama yang belum lo cek" sub={<span role="status" className={msg && !msg.ok ? "text-destructive" : ""}>{msg?.text ?? (count ? `${num(count)} loker sudah lebih dari ${days} hari. Bisa lo balikin kapan aja.` : `Nggak ada yang lebih dari ${days} hari.`)}</span>}>
        {count > 0 && <button type="button" className="btn" onClick={() => setOpen(true)}>Lewati {num(count)} loker</button>}
      </SettingRow>
      <Modal open={open} onClose={() => setOpen(false)} title={`Lewati ${num(count)} loker lama?`} sub={`Loker yang belum lo cek dan sudah lebih dari ${days} hari pindah ke Dilewati. Yang lo bintangin tetap di tempatnya.`}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)}>Batal</button>
            <button type="button" className="btn btn-primary" disabled={pending} onClick={() => start(async () => {
              const res = await skipStale();
              setMsg(res.ok ? { ok: true, text: `${num(res.skipped)} loker dilewati.` } : { ok: false, text: res.error });
              setOpen(false);
            })}>{pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Lewati</button>
          </>
        }>
        <span />
      </Modal>
    </>
  );
}
