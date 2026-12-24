"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { addManualJob } from "@/app/actions";
import { Toggle } from "@/components/modal";
import { reach } from "@/components/offline";
import { STAGE_LABEL, STAGES } from "@/lib/types";

export function NewJobForm({ hasCv }: { hasCv: boolean }) {
  const [rate, setRate] = useState(hasCv);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <form
      className="card max-w-[47.5rem] p-5 lg:p-[26px]"
      // onSubmit, not action: a form action clears what you typed when the server rejects it.
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        if (rate) fd.set("score", "on");
        setError("");
        start(async () => {
          const res = await reach(addManualJob(fd));
          if (res && !res.ok) setError(res.error);
        });
      }}
    >
      {/* Locked while it saves: the page of the new job opens after that, without what was typed meanwhile. */}
      <fieldset disabled={pending} className="min-w-0 space-y-5">
        <div>
          <label className="label" htmlFor="new-url">Link loker</label>
          <input id="new-url" name="url" type="text" inputMode="url" className="input" placeholder="https://" />
        </div>
        <div className="grid gap-5 sm:grid-cols-2 sm:gap-x-3.5">
          <div>
            <label className="label" htmlFor="new-title">Posisi (wajib)</label>
            <input id="new-title" name="title" required className="input" placeholder="Misalnya Backend Engineer" />
          </div>
          <div>
            <label className="label" htmlFor="new-company">Perusahaan (wajib)</label>
            <input id="new-company" name="company" required className="input" placeholder="Nama perusahaan" />
          </div>
          <div>
            <label className="label" htmlFor="new-location">Lokasi</label>
            <input id="new-location" name="location" className="input" placeholder="Kota atau remote" />
          </div>
          <div>
            <label className="label" htmlFor="new-stage">Tahap sekarang</label>
            <select id="new-stage" name="stage" defaultValue="new" className="input">
              {STAGES.map((s) => <option key={s} value={s}>{s === "new" ? "Baru ketemu" : STAGE_LABEL[s]}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className="label" htmlFor="new-description">Isi loker</label>
          <textarea id="new-description" name="description" rows={8} className="input" placeholder="Tempel isi lokernya di sini. Dipakai buat nilai kecocokan dan bikin CV." />
        </div>
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-[15px] leading-[21px] font-semibold">Langsung nilai pakai AI</p>
            <p className="text-[14px] leading-5 text-muted-foreground">{hasCv ? "Hasilnya muncul sekitar 1 menit" : <>AI butuh CV lo dulu. <Link href="/profile" className="link">Masukin CV</Link></>}</p>
          </div>
          <Toggle on={rate} onChange={setRate} label="Langsung nilai pakai AI" disabled={!hasCv} />
        </div>
        {error && <p role="alert" className="text-[14px] text-destructive">{error}</p>}
        <div className="flex justify-end gap-2">
          <Link href="/jobs" className="btn btn-lg">Batal</Link>
          <button className="btn btn-primary btn-lg" disabled={pending}>
            {pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Simpan loker
          </button>
        </div>
      </fieldset>
    </form>
  );
}
