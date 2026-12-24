"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

/** Text the user would have to write again. A switch or a choice is one click. */
export const isTyping = (el: HTMLElement) => el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !["radio", "checkbox"].includes((el as HTMLInputElement).type));

/** A native <dialog>: focus stays inside, Esc closes it, and so does a click on the dark area while nothing is typed. */
export function Modal({ open, onClose, title, sub, children, footer, width = 540 }: { open: boolean; onClose: () => void; title: string; sub?: ReactNode; children: ReactNode; footer?: ReactNode; width?: number }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  /** Where the press began: selecting text and letting go outside must not close the dialog and lose what was typed. */
  const pressed = useRef<EventTarget | null>(null);
  /** Something was typed: a tap next to the dialog, for example to put the keyboard away, must not throw it out. */
  const typed = useRef(false);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      typed.current = false;
      d.showModal();
      // The browser starts at the close button, and typing went nowhere. Not on a phone: the keyboard would cover the dialog.
      if (matchMedia("(pointer: fine)").matches) d.querySelector<HTMLElement>("input:not([type=hidden], [type=radio], [type=checkbox]), textarea")?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);
  // Page data that changed behind the dialog waited for it to close: see TaskWatcher.
  useEffect(() => {
    if (open) return () => void dispatchEvent(new Event("trackjob:tasks"));
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onClose={onClose}
      onInput={(e) => {
        typed.current ||= isTyping(e.target as HTMLElement);
      }}
      onPointerDown={(e) => {
        pressed.current = e.target;
      }}
      onClick={(e) => {
        if (e.target === ref.current && pressed.current === ref.current && !typed.current) onClose();
      }}
      style={{ maxWidth: `min(${width}px, calc(100vw - 2rem))` }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-[20px] bg-card p-0 text-left text-foreground shadow-[0_18px_50px_rgb(26_26_26/0.22)] backdrop:bg-foreground/40"
    >
      {open && (
        <div className="p-6">
          <div className="mb-5 flex items-start gap-4">
            <div className="min-w-0 flex-1">
              <h2 id={id} className="text-[20px] leading-[26px] font-semibold tracking-[-0.012em] [overflow-wrap:anywhere]">{title}</h2>
              {sub && <p className="mt-0.5 text-[14px] leading-5 text-muted-foreground [overflow-wrap:anywhere]">{sub}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label="Tutup" className="-m-2 rounded-full p-2 text-muted-foreground hover:bg-hover hover:text-foreground">
              <X aria-hidden className="size-5" />
            </button>
          </div>
          {children}
          {footer && <div className="mt-6 flex flex-wrap justify-end gap-2">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

/** On/off switch. Controlled: the parent owns the value. */
export function Toggle({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors before:absolute before:-inset-2.5 before:content-[''] disabled:opacity-50 ${on ? "bg-foreground" : "bg-border-strong"}`}
    >
      <span aria-hidden className={`absolute top-0.5 left-0.5 size-[18px] rounded-full bg-white transition-transform ${on ? "translate-x-4" : ""}`} />
    </button>
  );
}

/** Copies text and says so for two seconds. */
export { CopyButton } from "./cv-editor";
