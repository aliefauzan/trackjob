"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A button with a small panel of links or buttons under it. Closes on Esc, on a click outside and
 * after a choice. The panel stays mounted, so an action started from it can finish.
 */
export function Popover({ trigger, label, className = "btn", children, width = "w-64", side = "right-0" }: { trigger: ReactNode; /** Accessible name when the trigger is only an icon. */ label?: string; className?: string; children: ReactNode; width?: string; /** Which edge of the trigger the panel lines up with. */ side?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button ref={button} type="button" className={className} aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {trigger}
      </button>
      <div
        hidden={!open}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a, button")) setOpen(false);
        }}
        className={`absolute z-20 ${side} mt-2 max-w-[calc(100vw-2rem)] rounded-[14px] border border-border bg-card p-1.5 shadow-[0_12px_32px_rgb(28_26_25/0.14)] ${width}`}
      >
        {children}
      </div>
    </div>
  );
}

/** One line in a Popover. Use on a link or a button. */
export const POPOVER_ITEM = "flex min-h-10 w-full items-center gap-2.5 rounded-[9px] px-3 text-left text-[14px] leading-5 font-medium hover:bg-hover";
