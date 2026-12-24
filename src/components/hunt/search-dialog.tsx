"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Modal, Toggle } from "@/components/modal";
import { DEFAULT_RUN_OPTIONS, WITHIN, type HuntRunOptions } from "./options";
import { huntBody, requestRun } from "./use-hunt-control";

const TOPS = [5, 10, 15, 20, 30, 50];

/** The options of one search. `usual` is how long a search normally takes, in words. */
export function SearchDialog({ open, onClose, options, onOptions, onStart, pending, blocked, error, usual }: {
  open: boolean;
  onClose: () => void;
  options: HuntRunOptions;
  onOptions: (o: HuntRunOptions) => void;
  onStart: () => void;
  pending: boolean;
  /** Why a search cannot start now, or null. */
  blocked?: string | null;
  error?: string | null;
  usual?: string | null;
}) {
  const set = (patch: Partial<HuntRunOptions>) => onOptions({ ...options, ...patch });
  return (
    <Modal
      open={open}
      onClose={onClose}
      width={500}
      title="Cari loker baru"
      sub={usual ? `Biasanya sekitar ${usual}` : "Biasanya sekitar setengah jam"}
      footer={
        <>
          <button type="button" className="btn btn-lg" onClick={onClose}>Batal</button>
          <button type="button" className="btn btn-lg btn-primary" onClick={onStart} disabled={pending || !!blocked}>
            {pending && <Loader2 aria-hidden className="size-4 animate-spin" />} Mulai cari
          </button>
        </>
      }
    >
      <fieldset>
        <legend className="label">Loker yang diposting</legend>
        <div className="tabs">
          {WITHIN.map((w) => (
            <button key={w.value} type="button" aria-pressed={options.within === w.value} onClick={() => set({ within: w.value })} className="max-md:min-h-10 max-md:px-2.5">
              {w.label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="mt-5 divide-y divide-border border-t border-border">
        <Row title="Nilai pakai AI" sub="Loker baru langsung dibandingin sama CV lo">
          <Toggle label="Nilai pakai AI" on={options.score} onChange={(score) => set({ score })} />
        </Row>
        <Row title="Cek ulang loker yang ketemu" sub="Buang yang sudah tutup atau kelamaan">
          <Toggle label="Cek ulang loker yang ketemu" on={options.refilter} onChange={(refilter) => set({ refilter })} />
        </Row>
        <Row title={<label htmlFor="hunt-top">Tampilkan berapa terbaik?</label>}>
          <select id="hunt-top" className="input w-[84px]" value={options.top} onChange={(e) => set({ top: Number(e.target.value) })}>
            {TOPS.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </Row>
      </div>
      {(blocked || error) && <p role="alert" className="mt-3 text-[14px] leading-5 text-destructive">{blocked ?? error}</p>}
    </Modal>
  );
}

function Row({ title, sub, children }: { title: ReactNode; sub?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5">
      <div className="min-w-0">
        <div className="text-[15px] leading-[21px] font-semibold">{title}</div>
        {sub && <p className="text-[14px] leading-5 text-muted-foreground">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

/** "Cari loker baru" on any page: asks for the options, starts the search and opens /hunt. */
export function StartSearchButton({ children = "Cari loker baru", className = "btn btn-glow", usual }: { children?: ReactNode; className?: string; usual?: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState(DEFAULT_RUN_OPTIONS);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setPending(true);
    setError(null);
    const out = await requestRun(huntBody(options));
    setPending(false);
    if (!out.ok) return setError(out.error);
    setOpen(false);
    router.push("/hunt");
  };
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>{children}</button>
      <SearchDialog open={open} onClose={() => setOpen(false)} options={options} onOptions={setOptions} onStart={() => void start()} pending={pending} error={error} usual={usual} />
    </>
  );
}
