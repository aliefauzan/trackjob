"use client";

import { ChevronDown, Ellipsis } from "lucide-react";
import { StageBadge } from "@/components/ui";
import { CHOICES } from "@/lib/applications";
import { STAGE_LABEL, type Stage } from "@/lib/types";

/** A native select under a chip or a "…" button, so touch, keyboard and screen readers all work. */
export function StagePicker({ stage, label, onPick, look, disabled }: { stage: Stage; label: string; onPick: (to: Stage) => void; look: "chip" | "menu"; disabled?: boolean }) {
  return (
    <span className={`relative inline-flex shrink-0 items-center rounded-full has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary ${disabled ? "opacity-60" : ""} ${look === "menu" ? "size-7 justify-center text-muted-foreground hover:bg-hover hover:text-foreground pointer-coarse:size-10" : "pointer-coarse:min-h-10"}`}>
      {look === "menu" ? <Ellipsis aria-hidden className="size-4" /> : (
        <span className="relative inline-flex items-center whitespace-nowrap [&>span]:pr-7">
          <StageBadge stage={stage} />
          <ChevronDown aria-hidden className="pointer-events-none absolute right-2 size-3.5 opacity-70" />
        </span>
      )}
      <select
        aria-label={label}
        value={stage}
        disabled={disabled}
        onChange={(e) => onPick(e.target.value as Stage)}
        className="absolute inset-0 size-full cursor-pointer appearance-none text-[14px] opacity-0"
      >
        {(CHOICES.includes(stage) ? CHOICES : [stage, ...CHOICES]).map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
      </select>
    </span>
  );
}
