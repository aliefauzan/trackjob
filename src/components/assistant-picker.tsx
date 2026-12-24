"use client";

import { Check, Copy, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { assistantStatuses, testAssistant } from "@/app/assistant-actions";
import { Chip, type Tone } from "@/components/ui";
import { ASSISTANT_IDS, type AssistantId } from "@/lib/config";
import { ASSISTANTS } from "@/lib/llm/assistant-info";
import type { AssistantState, AssistantStatus } from "@/lib/llm/assistants";

const STATE: Record<AssistantState, { text: string; tone: Tone }> = {
  connected: { text: "Terhubung", tone: "green" },
  login: { text: "Perlu login", tone: "amber" },
  missing: { text: "Belum dipasang", tone: "gray" },
  error: { text: "Ada masalah", tone: "red" },
};
const UNKNOWN = { text: "Belum dicek", tone: "gray" as Tone };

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
    <fieldset>
      <legend className="sr-only">Mau pakai asisten apa?</legend>
      <div className="grid gap-3.5 lg:grid-cols-3">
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
    <div className={`card flex flex-col gap-4 p-5 ${selected ? "border-foreground outline outline-foreground" : ""}`}>
      <label className="flex cursor-pointer items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/assistants/${id}.png`} alt="" width={48} height={48} className="size-12 rounded-xl border border-border bg-card" />
        <span className="min-w-0 flex-1">
          <span className="block text-[18px] leading-6 font-semibold tracking-[-0.012em]">{label}</span>
          <span className="block text-[14px] leading-5 text-muted-foreground">{vendor}</span>
        </span>
        <input type="radio" name="assistant" className="size-5" checked={selected} onChange={props.onSelect} />
      </label>
      <div role="status">
        <Chip tone={checking ? "gray" : state.tone}>{checking ? "Lagi dicek…" : state.text}</Chip>
      </div>
      {status?.state === "login" && <Command intro="Login dulu. Tempel ini di Terminal:" command={loginCommand} />}
      {status?.state === "missing" &&
        (installHint.startsWith("https://") ? (
          <p className="text-[14px] leading-5 text-muted-foreground">
            Pasang dulu, caranya ada di{" "}
            <a className="link" href={installHint} target="_blank" rel="noreferrer">
              halaman {label}
            </a>
            .
          </p>
        ) : (
          <Command intro="Pasang dulu. Tempel ini di Terminal:" command={installHint} />
        ))}
      {status?.state === "error" && !blocked && <p className="text-[14px] leading-5 break-words text-muted-foreground">{status.detail.slice(0, 300)}</p>}
      {blocked && (
        <p className="text-[14px] leading-5 text-warning">
          Belum bisa buat nilai loker dan bikin CV otomatis, karena aksesnya ke file lain di laptop lo belum bisa dibatasi. Buat itu, pakai API key atau asisten lain.
        </p>
      )}
      <button type="button" className="btn mt-auto w-full" disabled={busy || checking} onClick={props.onCheck}>
        {checking && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Cek koneksi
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
      <p className="text-[14px] leading-5 text-muted-foreground">{intro}</p>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 rounded-[10px] bg-muted px-3 py-2 text-[13px] break-all">{command}</code>
        <button type="button" className="btn btn-sm" onClick={() => void copy()}>
          {copied ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />} {copied ? "Tersalin" : "Salin"}
        </button>
      </div>
    </div>
  );
}
