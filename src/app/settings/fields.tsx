"use client";

import { ChevronDown, Loader2, Plus, X } from "lucide-react";
import { useId, useRef, useState, useTransition, type ReactNode } from "react";
import { SettingRow } from "@/components/ui";

/** Small building blocks shared by the settings sections. All controlled: the section owns the value. */

export function CardSection({ title, sub, action, children, id }: { title: ReactNode; sub?: ReactNode; action?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="card card-pad scroll-mt-6">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="h-section">{title}</h2>
          {sub && <p className="mt-0.5 text-[14px] leading-5 text-muted-foreground">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Rows under a card title, with the hairline above the first one. */
export const Rows = ({ children }: { children: ReactNode }) => <div className="mt-3 -mb-2.5 border-t border-border">{children}</div>;

/** Settings hardly anyone changes: closed until asked for. */
export function Advanced({ title = "Lanjutan", sub, children }: { title?: string; sub?: string; children: ReactNode }) {
  return (
    <details className="card group">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-4 rounded-2xl p-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="h-section block">{title}</span>
          {sub && <span className="mt-0.5 block text-[14px] leading-5 text-muted-foreground">{sub}</span>}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="border-t border-border px-5 pb-2.5">{children}</div>
    </details>
  );
}

/** A closed part inside a card: title, one line, chevron. */
export function Disclosure({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return (
    <details className="group/d border-t border-border first:border-t-0">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-4 rounded-md py-3.5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] leading-[21px] font-semibold">{title}</span>
          {sub && <span className="block text-[14px] leading-5 text-muted-foreground">{sub}</span>}
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open/d:rotate-180" />
      </summary>
      {children}
    </details>
  );
}

const PILL = "inline-flex min-h-[26px] items-center gap-1.5 rounded-full bg-recessed py-1 pl-2.5 text-[13px] leading-[18px] font-medium text-[#45413f]";
const ADD = "inline-flex h-7 items-center gap-1.5 rounded-full border border-border-strong bg-card px-3 text-[13px] font-medium hover:bg-muted max-md:h-10";

/** A word with its remove button. */
export function RemovableChip({ children, name, onRemove, disabled }: { children: ReactNode; name: string; onRemove: () => void; disabled?: boolean }) {
  return (
    <li className={`${PILL} ${disabled ? "pr-2.5" : ""} max-w-full max-md:min-h-10`}>
      <span className="min-w-0 truncate">{children}</span>
      {!disabled && (
        <button type="button" onClick={onRemove} aria-label={`Hapus ${name}`} className="-my-1 inline-flex h-[26px] w-6 shrink-0 items-center justify-center rounded-full hover:text-foreground max-md:h-10 max-md:w-10">
          <X aria-hidden className="size-3" strokeWidth={2.2} />
        </button>
      )}
    </li>
  );
}

/** A list of words: chips with ×, and a button that opens a small input. Commas add several at once. */
export function ChipList({ value, onChange, add, label, placeholder }: { value: string[]; onChange: (v: string[]) => void; add: string; label: string; placeholder?: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const commit = () => {
    const have = new Set(value.map((v) => v.toLowerCase()));
    const fresh = text.split(",").map((s) => s.trim()).filter((s) => s && !have.has(s.toLowerCase()) && have.add(s.toLowerCase()));
    if (fresh.length) onChange([...value, ...fresh]);
    setText("");
  };
  return (
    <ul aria-label={label} className="flex flex-wrap items-center gap-[7px]">
      {value.map((v) => <RemovableChip key={v} name={v} onRemove={() => onChange(value.filter((x) => x !== v))}>{v}</RemovableChip>)}
      <li>
        {open ? (
          <input
            autoFocus
            aria-label={`${add}, tekan Enter buat nambahin`}
            className="h-7 w-52 max-w-full rounded-full border border-foreground bg-card px-3 text-[13px] outline-none max-md:h-10"
            placeholder={placeholder ?? "Ketik, lalu Enter"}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => { commit(); setOpen(false); }}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); commit(); }
              if (e.key === "Escape") { setText(""); setOpen(false); requestAnimationFrame(() => button.current?.focus()); }
            }}
          />
        ) : (
          <button ref={button} type="button" className={ADD} onClick={() => setOpen(true)}><Plus aria-hidden className="size-3.5" /> {add}</button>
        )}
      </li>
    </ul>
  );
}

/** Looks like a "+ Tambah" button, works like a menu: picking an option adds it. */
export function AddFrom({ label, options, onAdd }: { label: string; options: [value: string, label: string][]; onAdd: (v: string) => void }) {
  if (!options.length) return null;
  return (
    <li className={`${ADD} relative focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-foreground`}>
      <Plus aria-hidden className="size-3.5" /> <span aria-hidden>{label}</span>
      <select aria-label={label} value="" onChange={(e) => e.target.value && onAdd(e.target.value)} className="absolute -inset-px cursor-pointer opacity-0">
        <option value="">{label}</option>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </li>
  );
}

/** Pick any number of fixed options. */
export function Pills({ label, options, value, onChange }: { label: string; options: [value: string, label: string][]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-[7px]">
      {options.map(([k, l]) => {
        const on = value.includes(k);
        return (
          <button key={k} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== k) : [...value, k])}
            className={`inline-flex h-[30px] items-center rounded-full border px-3 text-[13px] font-medium max-md:h-10 ${on ? "border-foreground bg-foreground text-white" : "border-border-strong bg-card text-[#45413f] hover:bg-muted"}`}>
            {on && <span aria-hidden className="mr-1">✓</span>}{l}
          </button>
        );
      })}
    </div>
  );
}

/** One of a few, as a pill switch. */
export function Segmented<T extends string>({ label, options, value, onChange }: { label: string; options: [value: T, label: string][]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="segmented">
      {options.map(([v, l]) => <button key={v} type="button" aria-pressed={v === value} className="max-md:min-h-10" onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

export function Select<T extends string | number>({ label, value, options, onChange, className = "w-[130px]" }: { label: string; value: T; options: [value: T, label: string][]; onChange: (v: T) => void; className?: string }) {
  return (
    <span className={`relative inline-block max-w-full ${className}`}>
      <select aria-label={label} className="input cursor-pointer appearance-none truncate pr-9" value={String(value)} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)![0])}>
        {options.map(([v, l]) => <option key={String(v)} value={String(v)}>{l}</option>)}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute top-3 right-3.5 size-4 text-muted-foreground" />
    </span>
  );
}

/** Number setting as a menu of sensible values. A saved value outside the list stays in it. */
export function NumberSelect({ value, values, text, ...rest }: { label: string; value: number; values: number[]; text: (n: number) => string; onChange: (v: number) => void; className?: string }) {
  const all = values.includes(value) ? values : [...values, value].sort((a, b) => a - b);
  return <Select {...rest} value={value} options={all.map((n) => [n, text(n)])} />;
}

/** Free number between two limits, corrected when the field is left. */
export function NumberInput({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input aria-label={label} type="number" inputMode="numeric" min={min} max={max} className="input w-[130px]" value={text ?? value}
      onChange={(e) => {
        setText(e.target.value);
        const n = Math.round(Number(e.target.value));
        if (e.target.value !== "") onChange(Math.max(min, Math.min(max, n)));
      }}
      onBlur={() => setText(null)}
    />
  );
}

export function TextRow({ title, sub, value, onChange, placeholder, mono, list }: { title: string; sub?: ReactNode; value: string; onChange: (v: string) => void; placeholder?: string; mono?: boolean; list?: string[] }) {
  const id = useId();
  return (
    <SettingRow title={title} sub={sub}>
      <input aria-label={title} list={list ? id : undefined} className={`input w-full sm:w-72 ${mono ? "font-mono text-[13px]" : ""}`} placeholder={placeholder} value={value} spellCheck={false} onChange={(e) => onChange(e.target.value)} />
      {list && <datalist id={id}>{list.map((v) => <option key={v} value={v} />)}</datalist>}
    </SettingRow>
  );
}

/** Runs a check with the saved settings and says how it went. Off while there are unsaved edits. */
export function CheckButton({ children, run, dirty, className = "btn" }: { children: ReactNode; run: () => Promise<{ ok: boolean; text: string }>; dirty: boolean; className?: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1.5">
      <span role="status" className={`text-[13px] leading-[18px] ${dirty ? "text-muted-foreground" : msg?.ok ? "text-success" : "text-destructive"}`}>
        {dirty ? "Simpan dulu, tes pakai yang tersimpan" : pending ? "" : msg?.text}
      </span>
      <button type="button" className={className} disabled={pending || dirty} onClick={() => start(async () => setMsg(await run().catch(() => ({ ok: false, text: "TrackJob nggak jawab. Coba lagi." }))))}>
        {pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} {children}
      </button>
    </div>
  );
}
