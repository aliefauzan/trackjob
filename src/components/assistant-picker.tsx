"use client";

import { Check, Copy, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { assistantStatuses, testAssistant } from "@/app/assistant-actions";
import { ASSISTANT_IDS, type AssistantId } from "@/lib/config";
import { ASSISTANTS } from "@/lib/llm/assistant-info";
import type { AssistantState, AssistantStatus } from "@/lib/llm/assistants";

const STATE: Record<AssistantState, { text: string; tone: string }> = {
  connected: { text: "Terhubung", tone: "text-emerald-700" },
  login: { text: "Perlu login", tone: "text-amber-700" },
  missing: { text: "Belum dipasang", tone: "text-zinc-500" },
  error: { text: "Ada masalah", tone: "text-red-700" },
};
const UNKNOWN = { text: "Belum dicek", tone: "text-zinc-500" };

/** Picks the assistant that does TrackJob's AI work. The parent form saves the choice. */
export function AssistantPicker({ value, onChange }: { value: AssistantId; onChange: (id: AssistantId) => void }) {
  const [statuses, setStatuses] = useState<Partial<Record<AssistantId, AssistantStatus | null>>>({});
  const [antigravityAllowed, setAntigravityAllowed] = useState(false);
  const [checking, setChecking] = useState<AssistantId | null>(null);

  useEffect(() => {
    assistantStatuses()
      .then((res) => {
        setStatuses(res.statuses);
        setAntigravityAllowed(res.antigravityAllowed);
      })
      .catch(() => {});
  }, []);

  const check = async (id: AssistantId) => {
    setChecking(id);
    const status = await testAssistant(id).catch((e: Error): AssistantStatus => ({ state: "error", detail: e.message, at: "" }));
    setStatuses((all) => ({ ...all, [id]: status }));
    setChecking(null);
  };

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-semibold">Mau pakai asisten apa?</legend>
      <p className="text-xs text-zinc-500">Asisten ini yang nilai loker, bikin CV, dan nyiapin interview. Pakai langganan lo sendiri, tanpa API key. Pilihan baru kesimpen setelah lo klik Save.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        {ASSISTANT_IDS.map((id) => (
          <AssistantCard
            key={id}
            id={id}
            status={statuses[id] ?? null}
            selected={value === id}
            checking={checking === id}
            busy={checking !== null}
            blocked={id === "antigravity" && !antigravityAllowed}
            onSelect={() => onChange(id)}
            onCheck={() => void check(id)}
          />
        ))}
      </div>
    </fieldset>
  );
}

export function AssistantCard(props: {
  id: AssistantId;
  status: AssistantStatus | null;
  selected: boolean;
  checking: boolean;
  busy?: boolean;
  /** TrackJob may not call this assistant by itself yet. */
  blocked: boolean;
  onSelect: () => void;
  onCheck: () => void;
}) {
  const { id, status, selected, checking, busy, blocked } = props;
  const { label, vendor, loginCommand, installHint } = ASSISTANTS[id];
  const state = status ? STATE[status.state] : UNKNOWN;
  return (
    <div className={`space-y-2 rounded-lg border p-3 text-sm ${selected ? "border-zinc-900" : "border-zinc-200"}`}>
      <label className="flex cursor-pointer items-start gap-2">
        <input type="radio" name="assistant" className="mt-1" checked={selected} onChange={props.onSelect} />
        <span>
          <span className="block font-medium">{label}</span>
          <span className="block text-xs text-zinc-500">{vendor}</span>
        </span>
      </label>
      <div role="status" className={`text-xs font-medium ${state.tone}`}>
        {checking ? "Lagi dicek…" : state.text}
      </div>
      {status?.state === "login" && <Command intro="Login dulu. Tempel ini di Terminal:" command={loginCommand} />}
      {status?.state === "missing" &&
        (installHint.startsWith("https://") ? (
          <p className="text-xs text-zinc-600">
            Pasang dulu, caranya ada di{" "}
            <a className="underline" href={installHint} target="_blank" rel="noreferrer">
              halaman {label}
            </a>
            .
          </p>
        ) : (
          <Command intro="Pasang dulu. Tempel ini di Terminal:" command={installHint} />
        ))}
      {status?.state === "error" && !blocked && <p className="text-xs break-words text-zinc-600">{status.detail.slice(0, 300)}</p>}
      {blocked && (
        <p className="text-xs text-amber-800">
          Belum bisa dipakai buat kerjaan otomatis TrackJob, kayak nilai loker dan bikin CV. {label} masih bisa baca file lain di laptop lo, dan itu belum bisa dibatasi. Pakai API key di bawah, atau pilih Claude Code atau Codex.
        </p>
      )}
      <button type="button" className="btn btn-sm" disabled={busy || checking} onClick={props.onCheck}>
        {checking && <Loader2 className="size-3 animate-spin" />} Cek koneksi
      </button>
    </div>
  );
}

function Command({ intro, command }: { intro: string; command: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {} // No clipboard access: the command stays on screen to select by hand.
  };
  return (
    <div className="space-y-1">
      <p className="text-xs text-zinc-600">{intro}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 rounded bg-zinc-100 px-2 py-1 text-xs break-all">{command}</code>
        <button type="button" className="btn btn-sm" onClick={() => void copy()}>
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />} {copied ? "Tersalin" : "Salin"}
        </button>
      </div>
    </div>
  );
}
