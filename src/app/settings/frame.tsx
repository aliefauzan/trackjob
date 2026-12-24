"use client";

import { ChevronLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { Modal } from "@/components/modal";
import { Banner, PageHead, Tabs } from "@/components/ui";
import { mergeEdits } from "@/lib/config";
import { settingsTabs, type SectionKey } from "./sections";

/** Only these are read when a search starts. The other settings count at once. */
const SEARCH_TABS: SectionKey[] = ["sources", "keywords", "filters"];

export type SaveResult = { ok: true } | { ok: false; error: string };

/**
 * Edits that were not saved when the section went away without a click we could ask about (the
 * browser's Back button). Kept for this page load only, and only used again while the saved
 * settings they started from are still the same.
 */
const drafts = new Map<string, { base: string; value: unknown }>();

/**
 * A section's form value, whether it differs from what is saved, and a way to mark it saved.
 * `base` is what the form started from. `markSaved(sent, stored)` takes what the server stored, which can
 * hold edits from another tab, and keeps what was typed while the save was on its way.
 */
export function useDraft<T>(tab: SectionKey, initial: T) {
  const [first] = useState(() => {
    const base = JSON.stringify(initial);
    const kept = drafts.get(tab);
    return { base, value: kept?.base === base ? (kept.value as T) : initial };
  });
  const [value, setValue] = useState<T>(first.value);
  const [saved, setSaved] = useState(first.base);
  const dirty = JSON.stringify(value) !== saved;
  useEffect(() => {
    if (dirty) drafts.set(tab, { base: saved, value });
    else drafts.delete(tab);
  }, [tab, dirty, saved, value]);
  const markSaved = (sent: T, stored: T = sent) => {
    setSaved(JSON.stringify(stored));
    setValue((now) => mergeEdits(sent, now, stored));
  };
  return { value, setValue, dirty, base: JSON.parse(saved) as T, markSaved, discard: () => drafts.delete(tab) };
}

/** Asks before a click leaves the page with unsaved edits. Closing the tab gets the browser's own question. */
function useLeaveGuard(dirty: boolean) {
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    // Capture on window: runs before Next's own link handler.
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download") || a.origin !== location.origin) return;
      if (a.pathname === location.pathname && a.search === location.search && a.hash) return;
      e.preventDefault();
      e.stopPropagation();
      setTarget(a.pathname + a.search + a.hash);
    };
    addEventListener("beforeunload", unload);
    addEventListener("click", click, true);
    return () => {
      removeEventListener("beforeunload", unload);
      removeEventListener("click", click, true);
    };
  }, [dirty]);
  return { target, clear: () => setTarget(null) };
}

/** Head, tabs and the one Simpan button of a settings section. */
export function SettingsFrame({ tab, title, sub, actions, dirty, onSave, onDiscard, children }: {
  tab: SectionKey;
  title: string;
  sub: string;
  actions?: ReactNode;
  dirty: boolean;
  /** Saves and marks the value saved. */
  onSave: () => Promise<SaveResult>;
  onDiscard: () => void;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<SaveResult | null>(null);
  const { target, clear } = useLeaveGuard(dirty);

  const save = (then?: string) =>
    start(async () => {
      let res: SaveResult;
      try {
        res = await onSave();
      } catch {
        res = { ok: false, error: "TrackJob nggak jawab. Cek apakah masih jalan dan lo masih masuk, lalu coba lagi. Isian lo masih ada di sini." };
      }
      setResult(res);
      clear();
      if (res.ok && then) router.push(then);
      if (res.ok) setTimeout(() => setResult((r) => (r === res ? null : r)), 5000);
      else scrollTo({ top: 0 });
    });
  const button = (label = "Simpan") => (
    <button type="button" className="btn btn-primary" disabled={pending} onClick={() => save()}>
      {pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} {label}
    </button>
  );

  return (
    <>
      <Link href="/settings" className="mb-3 inline-flex min-h-10 items-center gap-1.5 text-[14px] font-medium text-[#45413f] hover:text-foreground lg:hidden">
        <ChevronLeft aria-hidden className="size-3.5" strokeWidth={2.2} /> Pengaturan
      </Link>
      <PageHead title={title} sub={sub} actions={<>{actions}{button()}</>} />
      <div className="mb-6 hidden lg:block"><Tabs label="Bagian pengaturan" items={settingsTabs(tab)} /></div>
      <p role="status" className="sr-only">{pending ? "Nyimpen…" : dirty ? "Ada perubahan yang belum disimpan" : result?.ok ? "Tersimpan" : ""}</p>
      {result && !result.ok && <div role="alert" className="mb-5"><Banner tone="red" title="Belum kesimpan">{result.error}</Banner></div>}
      <div className="space-y-6">{children}</div>
      {(dirty || result?.ok) && (
        <div className="pointer-events-none sticky bottom-24 z-20 mt-6 flex justify-center lg:bottom-5">
          <div className="pointer-events-auto flex items-center gap-3 rounded-full border border-border bg-card py-1.5 pr-1.5 pl-4 text-[14px] font-medium shadow-[0_8px_28px_rgb(26_26_26/0.16)]">
            {dirty ? <><span>Belum disimpan</span>{button()}</> : <span className="py-1.5 pr-2.5 text-success">{SEARCH_TABS.includes(tab) ? "Tersimpan. Dipakai mulai pencarian berikutnya." : "Tersimpan."}</span>}
          </div>
        </div>
      )}
      <Modal
        open={target != null}
        onClose={clear}
        title="Perubahan lo belum disimpan"
        sub="Kalau pindah sekarang, perubahannya hilang."
        footer={
          <>
            <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => { const to = target!; onDiscard(); clear(); router.push(to); }}>Buang perubahan</button>
            <button type="button" className="btn btn-primary" disabled={pending} onClick={() => save(target!)}>
              {pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Simpan, lalu pindah
            </button>
          </>
        }
      >
        <span />
      </Modal>
    </>
  );
}
