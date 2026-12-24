"use client";

import type { ReactNode } from "react";
import { ChipList } from "./fields";

export type SkillOptions = { requested: { name: string; count: number }[]; common: string[] };

/** Tick the skills you have that the portfolio does not show yet. Stored in tailoring.extraSkills. */
export function SkillPicker({ options, value, onChange }: { options: SkillOptions; value: string[]; onChange: (v: string[]) => void }) {
  const same = (a: string) => (b: string) => a.toLowerCase() === b.toLowerCase();
  const toggle = (n: string) => onChange(value.some(same(n)) ? value.filter((v) => !same(n)(v)) : [...value, n]);
  const known = new Set([...options.requested.map((r) => r.name), ...options.common].map((n) => n.toLowerCase()));
  const own = value.filter((v) => !known.has(v.toLowerCase()));
  const chip = (n: string, suffix?: ReactNode) => {
    const on = value.some(same(n));
    return (
      <button key={n} type="button" aria-pressed={on} onClick={() => toggle(n)} className={`inline-flex h-[30px] items-center rounded-full border px-3 text-[13px] font-medium max-md:h-10 ${on ? "border-foreground bg-foreground text-white" : "border-border-strong bg-card text-[#45413f] hover:bg-muted"}`}>
        {on && <span aria-hidden className="mr-1">✓</span>}{n}{suffix}
      </button>
    );
  };
  return (
    <div className="space-y-4 pb-3.5">
      <p className="text-[14px] leading-5 text-muted-foreground">Dihitung waktu nilai loker. Di CV cuma boleh masuk daftar skill, nggak pernah dikarang jadi pengalaman.</p>
      {options.requested.length > 0 && (
        <div role="group" aria-label="Sering diminta loker lo">
          <h3 className="label">Sering diminta loker lo</h3>
          <div className="flex flex-wrap gap-[7px]">{options.requested.map((r) => chip(r.name, <span className="ml-1.5 opacity-70"><span aria-hidden>{r.count}</span><span className="sr-only">, diminta {r.count} loker</span></span>))}</div>
        </div>
      )}
      <div role="group" aria-label="Skill umum">
        <h3 className="label">Skill umum</h3>
        <div className="flex flex-wrap gap-[7px]">{options.common.map((n) => chip(n))}</div>
      </div>
      <div>
        <h3 className="label">Tambahan lo sendiri</h3>
        <ChipList label="Skill tambahan lo sendiri" add="Tambah skill" value={own} onChange={(next) => {
          const kept = value.filter((v) => known.has(v.toLowerCase()));
          // Something typed here that is already in the lists above just gets ticked there.
          onChange([...kept, ...next.filter((n) => !kept.some(same(n)))]);
        }} />
      </div>
    </div>
  );
}
