"use client";

import { Toggle } from "@/components/modal";
import { SettingRow } from "@/components/ui";
import type { AutomationConfig } from "@/lib/config";
import { saveSection } from "./actions";
import { AddFrom, Advanced, CardSection, NumberSelect, RemovableChip, Rows, TextRow } from "./fields";
import { SettingsFrame, useDraft } from "./frame";
import { cronToTimes, freeTimes, listTimes, timesToCron, type DayTime } from "./schedule";
import { saveError } from "./sections";

const DEFAULT_CRON = "0 8,13,19 * * *";
const PERCENTS = Array.from({ length: 21 }, (_, i) => i * 5);
const percent = (n: number) => `${n}%`;

export function AutomationSection({ initial }: { initial: AutomationConfig }) {
  const { value: cfg, setValue: set, dirty, base, markSaved, discard } = useDraft("automation", initial);
  const patch = (p: Partial<AutomationConfig>) => set((c) => ({ ...c, ...p }));
  const times = cronToTimes(cfg.cron);

  return (
    <SettingsFrame
      tab="automation"
      title="Apa yang jalan sendiri?"
      sub="Kirim lamaran selalu lo sendiri yang klik"
      dirty={dirty}
      onDiscard={discard}
      onSave={async () => {
        const res = await saveSection("automation", base, cfg);
        if (res.ok) markSaved(cfg, res.value);
        return res.ok ? res : { ok: false, error: saveError("automation", res.error) };
      }}
    >
      <CardSection title="Cari loker otomatis">
        <Rows>
          <SettingRow title="Cari loker terjadwal" sub={!cfg.enabled ? "Mati. Sekarang lo cari manual" : times ? `Nyala. Tiap hari jam ${listTimes(times)}` : "Nyala, pakai jadwal khusus"}>
            <Toggle label="Cari loker terjadwal" on={cfg.enabled} onChange={(v) => patch({ enabled: v })} />
          </SettingRow>
          <Schedule cron={cfg.cron} times={times} onChange={(cron) => patch({ cron })} />
          <SettingRow title="Nilai loker baru pakai AI" sub={cfg.autoScore ? "Di pencarian terjadwal. Pencarian manual diatur waktu lo mulai" : "Mati, jadi CV otomatis juga nggak dibikin"}>
            <Toggle label="Nilai loker baru pakai AI" on={cfg.autoScore} onChange={(v) => patch({ autoScore: v })} />
          </SettingRow>
        </Rows>
      </CardSection>

      <CardSection title="Batas skor">
        <Rows>
          <SettingRow title="Masuk daftar Cocok mulai dari" sub="Yang belum dinilai AI butuh 10% lebih tinggi">
            <NumberSelect label="Masuk daftar Cocok mulai dari" className="w-[110px]" values={PERCENTS} text={percent} value={cfg.shortlistMinScore} onChange={(v) => patch({ shortlistMinScore: v })} />
          </SettingRow>
          <SettingRow title="Langsung dibuatin CV mulai dari" sub="Cuma habis pencarian terjadwal. Hasilnya PDF">
            <NumberSelect label="Langsung dibuatin CV mulai dari" className="w-[110px]" values={PERCENTS} text={percent} value={cfg.autoTailorMinScore} onChange={(v) => patch({ autoTailorMinScore: v })} />
          </SettingRow>
          <SettingRow title="Maksimal CV otomatis per pencarian">
            <NumberSelect label="Maksimal CV otomatis per pencarian" className="w-[140px]" values={[0, 1, 2, 3, 5, 10, 15, 20, 30, 50]} text={(n) => (n ? `${n} CV` : "Nggak ada")} value={cfg.maxTailorPerRun} onChange={(v) => patch({ maxTailorPerRun: v })} />
          </SettingRow>
        </Rows>
      </CardSection>

      <CardSection title="Lamaran">
        <Rows>
          <SettingRow title="Maksimal bantuan isi form per hari">
            <NumberSelect label="Maksimal bantuan isi form per hari" className="w-[120px]" values={[1, 3, 5, 10, 15, 20, 30, 50, 100]} text={(n) => `${n} form`} value={cfg.dailyApplyLimit} onChange={(v) => patch({ dailyApplyLimit: v })} />
          </SettingRow>
          <SettingRow title="Ingetin follow-up setelah" sub="Kalau belum ada balasan">
            <NumberSelect label="Ingetin follow-up setelah" className="w-[150px]" values={[1, 3, 5, 7, 10, 14, 21, 30, 60]} text={(n) => `${n} hari kerja`} value={cfg.followUpAfterDays} onChange={(v) => patch({ followUpAfterDays: v })} />
          </SettingRow>
          <SettingRow title="Siapin bahan interview otomatis" sub="Begitu lamaran masuk tahap interview">
            <Toggle label="Siapin bahan interview otomatis" on={cfg.autoPrepOnInterview} onChange={(v) => patch({ autoPrepOnInterview: v })} />
          </SettingRow>
        </Rows>
      </CardSection>

      <Advanced sub="Jadwal khusus dan jeda ke LinkedIn">
        <TextRow title="Jadwal cron" sub={<>Menit, jam, tanggal, bulan, hari. Contoh hari kerja jam 8: <code className="font-mono text-[13px]">0 8 * * 1-5</code></>} mono value={cfg.cron} onChange={(v) => patch({ cron: v })} />
        <SettingRow title="Jeda antar permintaan ke LinkedIn" sub="Makin lama makin aman dari blokir">
          <NumberSelect label="Jeda antar permintaan ke LinkedIn" values={[500, 1000, 1500, 2000, 3000, 5000, 10000]} text={(n) => `${(n / 1000).toLocaleString("id-ID")} detik`} value={cfg.requestDelayMs} onChange={(v) => patch({ requestDelayMs: v })} />
        </SettingRow>
      </Advanced>
    </SettingsFrame>
  );
}

function Schedule({ cron, times, onChange }: { cron: string; times: DayTime[] | null; onChange: (cron: string) => void }) {
  if (!times) {
    return (
      <SettingRow title="Jamnya" sub={<>Jadwal khusus: <code className="font-mono text-[13px] text-foreground">{cron || "kosong"}</code>. Nggak bisa ditulis sebagai jam, jadi dibiarin apa adanya.</>}>
        <button type="button" className="btn" onClick={() => onChange(DEFAULT_CRON)}>Ganti ke jam biasa</button>
      </SettingRow>
    );
  }
  // timesToCron only refuses what these buttons cannot produce: no times, or mixed minutes.
  const set = (next: DayTime[]) => onChange(timesToCron(next) ?? cron);
  return (
    <SettingRow title="Jamnya" sub="Bisa lebih dari satu">
      <ul aria-label="Jam pencarian" className="flex flex-wrap items-center gap-[7px]">
        {times.map((t) => <RemovableChip key={t} name={`jam ${t}`} disabled={times.length === 1} onRemove={() => set(times.filter((x) => x !== t))}>{t}</RemovableChip>)}
        <AddFrom label="Tambah jam" options={freeTimes(times).map((t) => [t, t])} onAdd={(t) => set([...times, t as DayTime])} />
      </ul>
    </SettingRow>
  );
}
