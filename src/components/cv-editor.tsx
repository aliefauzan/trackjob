"use client";

import { Check, Copy, Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { cvSchema, type Cv } from "@/lib/types";
import { jsonAfterSave, jsonOf, newVersion, REPLACED } from "./new-version";
import { reach, reachError } from "./offline";
import { useUnsaved } from "./use-unsaved";

/**
 * Friendly CV editor: bullets are one-per-line textareas, skills are
 * "Category: a, b, c" lines. "JSON" is there for anything else.
 */
export function CvEditor({
  initial,
  onSave,
  version,
  saveLabel = "Simpan",
}: {
  initial: Cv;
  /** `seen`: the version that these edits started from. The answer can hold the version that the save made. */
  onSave: (json: string, seen?: string | null) => Promise<{ ok: boolean; error?: string; version?: string | null }>;
  /** When `initial` was stored. */
  version: string | null;
  saveLabel?: string;
}) {
  const [cv, setCv] = useState<Cv>(initial);
  const [raw, setRaw] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const { dirty, markSaved } = useUnsaved(raw === null || raw === jsonOf(cv) ? JSON.stringify(cv) : raw);
  const [seen, setSeen] = useState(version);
  /** Starts the form again: its list fields keep what was typed. */
  const [round, setRound] = useState(0);
  const other = pending ? null : newVersion(version, seen, dirty);
  // The AI made another CV while this page was open: show it, unless there are edits of your own.
  if (other === "show") {
    setSeen(version);
    setCv(initial);
    setRaw(null);
    setMsg(null);
    setRound(round + 1);
    markSaved(JSON.stringify(initial));
  }
  const problem = other === "keep" ? REPLACED : msg && !msg.ok ? msg.text : null;

  const set = <K extends keyof Cv>(k: K, v: Cv[K]) => setCv((c) => ({ ...c, [k]: v }));
  const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

  const save = () =>
    start(async () => {
      const json = raw ?? JSON.stringify(cv);
      const res = await reach(onSave(json, seen));
      if (res.ok && res.version) setSeen(res.version);
      if (res.ok) dispatchEvent(new Event("trackjob:tasks"));
      setMsg(res.ok ? { ok: true, text: "Tersimpan." } : { ok: false, text: res.error ?? "Gagal disimpan" });
      if (res.ok && raw) {
        const next = cvSchema.parse(JSON.parse(raw));
        setCv(next);
        setRaw((now) => jsonAfterSave(now, raw));
        markSaved(JSON.stringify(next));
      } else if (res.ok) markSaved(json);
    });

  return (
    <div className="space-y-4">
      {/* Sticky so Save stays in reach while editing a long CV. */}
      <div className="sticky top-12 z-10 -mx-1 flex flex-wrap items-center justify-between gap-2 bg-card px-1 py-2">
        <div className="segmented">
          <button type="button" aria-pressed={raw === null}
            onClick={() => {
              if (raw === null) return;
              try {
                // The form reads every list, so JSON of another shape must not get in.
                setCv(cvSchema.parse(JSON.parse(raw)));
                setRaw(null);
                setMsg(null);
              } catch {
                setMsg({ ok: false, text: "Benerin JSON-nya dulu" });
              }
            }}
          >
            Form
          </button>
          <button type="button" aria-pressed={raw !== null} onClick={() => setRaw(raw ?? jsonOf(cv))}>
            JSON
          </button>
        </div>
        <div className="flex items-center gap-3">
          <span role="status" className={`text-[13px] ${problem ? "text-destructive" : dirty && !pending ? "font-medium text-warning" : "text-success"}`}>
            {/* Why it was not saved comes first: a failed save also leaves the edits unsaved. */}
            {problem ?? (dirty && !pending ? "Belum disimpan" : msg?.text)}
          </span>
          <button type="button" className="btn btn-primary" onClick={save} disabled={pending || other === "keep"}>
            {pending && <Loader2 className="size-3.5 animate-spin" />} {saveLabel}
          </button>
        </div>
      </div>

      {raw !== null ? (
        <textarea aria-label="Isi CV dalam JSON" className="input min-h-[600px] font-mono text-xs" value={raw} onChange={(e) => setRaw(e.target.value)} />
      ) : (
        <div key={round} className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Nama" autoComplete="name" value={cv.name} onChange={(v) => set("name", v)} />
            <Field label="Judul singkat" value={cv.headline} onChange={(v) => set("headline", v)} />
            <Field label="Email" type="email" autoComplete="email" value={cv.contact.email} onChange={(v) => set("contact", { ...cv.contact, email: v })} />
            <Field label="Nomor HP" type="tel" autoComplete="tel" value={cv.contact.phone} onChange={(v) => set("contact", { ...cv.contact, phone: v })} />
            <Field label="Lokasi" value={cv.contact.location} onChange={(v) => set("contact", { ...cv.contact, location: v })} />
            <LinesField
              label="Link (nama | alamat, satu per baris)"
              textarea
              rows={2}
              value={cv.contact.links.map((l) => `${l.label} | ${l.url}`).join("\n")}
              onChange={(v) =>
                set("contact", {
                  ...cv.contact,
                  links: lines(v).map((l) => {
                    const [label, url] = l.includes("|") ? l.split("|").map((x) => x.trim()) : ["", l];
                    return { label, url };
                  }),
                })
              }
            />
          </div>
          <Field label="Ringkasan" textarea rows={4} value={cv.summary} onChange={(v) => set("summary", v)} />

          <div>
            <div className="label">Pengalaman</div>
            <div className="space-y-3">
              {cv.experience.map((e, i) => (
                <div key={i} className="rounded-[14px] border border-border p-4">
                  <div className="mb-2 text-sm font-medium">
                    {e.title} · {e.company} <span className="font-normal text-muted-foreground">({e.start} – {e.end})</span>
                  </div>
                  <LinesField
                    label="Poin (satu per baris)"
                    name={`Poin (satu per baris) ${e.title} di ${e.company}`}
                    textarea
                    rows={Math.max(3, e.bullets.length + 1)}
                    value={e.bullets.join("\n")}
                    onChange={(v) => set("experience", cv.experience.map((x, j) => (j === i ? { ...x, bullets: lines(v) } : x)))}
                  />
                </div>
              ))}
            </div>
          </div>

          {cv.projects.length > 0 && (
            <div>
              <div className="label">Proyek</div>
              <div className="space-y-3">
                {cv.projects.map((p, i) => (
                  <div key={i} className="rounded-[14px] border border-border p-4">
                    <div className="mb-2 text-sm font-medium">{p.name}</div>
                    <LinesField
                      label="Poin (satu per baris)"
                      name={`Poin (satu per baris) ${p.name}`}
                      textarea
                      rows={Math.max(2, p.bullets.length + 1)}
                      value={p.bullets.join("\n")}
                      onChange={(v) => set("projects", cv.projects.map((x, j) => (j === i ? { ...x, bullets: lines(v) } : x)))}
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          <LinesField
            label="Skill (Kategori: a, b, c, satu kelompok per baris)"
            textarea
            rows={Math.max(3, cv.skills.length + 1)}
            value={cv.skills.map((s) => `${s.category}: ${s.items.join(", ")}`).join("\n")}
            onChange={(v) =>
              set(
                "skills",
                lines(v).map((l) => {
                  const idx = l.indexOf(":");
                  return idx > 0
                    ? { category: l.slice(0, idx).trim(), items: l.slice(idx + 1).split(",").map((x) => x.trim()).filter(Boolean) }
                    : { category: "Skills", items: l.split(",").map((x) => x.trim()).filter(Boolean) };
                }),
              )
            }
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <LinesField label="Sertifikat (satu per baris)" textarea rows={3} value={cv.certifications.join("\n")} onChange={(v) => set("certifications", lines(v))} />
            <LinesField label="Pencapaian (satu per baris)" textarea rows={3} value={cv.achievements.join("\n")} onChange={(v) => set("achievements", lines(v))} />
            <LinesField label="Bahasa (satu per baris)" textarea rows={3} value={cv.languages.join("\n")} onChange={(v) => set("languages", lines(v))} />
          </div>
          <p className="text-[13px] text-muted-foreground">Jabatan, tanggal, pendidikan, dan detail proyek diubah lewat JSON.</p>
        </div>
      )}
    </div>
  );
}

/**
 * A textarea parsed into a list (bullets, skills…). It keeps what you type as is and only
 * parses it for the CV, so a trailing space or a new empty line is not removed mid-typing.
 */
function LinesField(props: Parameters<typeof Field>[0]) {
  const [text, setText] = useState(props.value);
  return (
    <Field
      {...props}
      value={text}
      onChange={(v) => {
        setText(v);
        props.onChange(v);
      }}
    />
  );
}

function Field({
  label,
  name,
  value,
  onChange,
  textarea,
  rows = 3,
  type,
  autoComplete,
}: {
  label: string;
  type?: string;
  autoComplete?: string;
  /** Accessible name when the visible label repeats (e.g. one "Bullets" box per role). */
  name?: string;
  value: string;
  onChange: (v: string) => void;
  textarea?: boolean;
  rows?: number;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      {textarea ? (
        <textarea aria-label={name ?? label} className="input field-sizing-content max-w-full min-w-0 text-sm [overflow-wrap:anywhere]" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input aria-label={name ?? label} type={type} autoComplete={autoComplete} className="input" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

export function TextDocEditor({ initial, version, onSave, label = "Isi surat" }: { initial: string; /** When this document was made. "Bikin ulang" makes another one. */ version: string; label?: string; onSave: (text: string) => Promise<{ ok: boolean; error?: string }> }) {
  const [text, setText] = useState(initial);
  const [shown, setShown] = useState(initial);
  const [seen, setSeen] = useState(version);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /** What Simpan sent. A CV comes back with another layout of the same JSON. */
  const [sent, setSent] = useState<string | null>(null);
  const other = newVersion(version, seen, text !== shown);
  // The AI changed or replaced this document while the page was open: show that version, unless there are edits of your own.
  if (other === "show") {
    setSeen(version);
    setShown(initial);
    setText(initial);
    setMsg(null);
  } else if (!other && shown !== initial) {
    setShown(initial);
    if (text === shown || text === sent) setText(initial);
  }
  const { dirty } = useUnsaved(text, initial);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <textarea aria-label={label} className="input min-h-[320px] text-[14px] leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex flex-wrap items-center justify-end gap-3">
        <span role="status" className="text-[13px] text-muted-foreground">{other === "keep" ? REPLACED : msg?.ok && dirty && !pending ? "Belum disimpan" : msg?.text}</span>
        <CopyButton text={text} />
        <button
          type="button"
          className="btn btn-primary"
          disabled={pending || other === "keep" || text === initial}
          onClick={() => {
            setSent(text);
            start(async () => {
              const r = await reach(onSave(text));
              if (r.ok) dispatchEvent(new Event("trackjob:tasks"));
              else setSent(null);
              setMsg(r.ok ? { ok: true, text: "Tersimpan. PDF-nya dibikin ulang." } : { ok: false, text: r.error ?? "Gagal disimpan" });
            });
          }}
        >
          {pending && <Loader2 className="size-3.5 animate-spin" />} Simpan
        </button>
      </div>
    </div>
  );
}

export function CopyButton({ text, label = "Salin", className = "btn" }: { text: string; label?: string; className?: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        // A page opened over plain http from a phone has no clipboard.
        const ok = await Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(() => true, () => false);
        setState(ok ? "done" : "failed");
        setTimeout(() => setState("idle"), 2000);
      }}
    >
      {state === "done" ? <Check aria-hidden className="size-3.5" /> : <Copy aria-hidden className="size-3.5" />}
      <span aria-live="polite">{state === "done" ? "Tersalin" : state === "failed" ? "Salin manual ya" : label}</span>
    </button>
  );
}

export function Checklist({ items, done, onChange }: { items: string[]; done: number[]; onChange: (done: number[]) => Promise<void> }) {
  const [state, setState] = useState(new Set(done));
  const [, start] = useTransition();
  return (
    <ul className="space-y-1.5">
      {items.map((item, i) => (
        <li key={i}>
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={state.has(i)}
              onChange={() => {
                const next = new Set(state);
                if (next.has(i)) next.delete(i);
                else next.add(i);
                setState(next);
                start(async () => {
                  const failed = reachError(await reach(onChange([...next])));
                  if (failed) window.alert(failed);
                });
              }}
            />
            <span className={state.has(i) ? "text-muted-foreground line-through" : ""}>{item}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}
