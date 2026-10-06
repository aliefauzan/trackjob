"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import type { Cv } from "@/lib/types";

/**
 * Friendly CV editor: bullets are one-per-line textareas, skills are
 * "Category: a, b, c" lines. "Raw JSON" is there for anything else.
 */
export function CvEditor({
  initial,
  onSave,
  saveLabel = "Save",
}: {
  initial: Cv;
  onSave: (json: string) => Promise<{ ok: boolean; error?: string }>;
  saveLabel?: string;
}) {
  const [cv, setCv] = useState<Cv>(initial);
  const [raw, setRaw] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  const set = <K extends keyof Cv>(k: K, v: Cv[K]) => setCv((c) => ({ ...c, [k]: v }));
  const lines = (s: string) => s.split("\n").map((l) => l.trim()).filter(Boolean);

  const save = () =>
    start(async () => {
      const json = raw ?? JSON.stringify(cv);
      const res = await onSave(json);
      setMsg(res.ok ? { ok: true, text: "Saved." } : { ok: false, text: res.error ?? "Failed" });
      if (res.ok && raw) {
        setCv(JSON.parse(raw));
        setRaw(null);
      }
    });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex gap-1 rounded-lg bg-zinc-100 p-1 text-xs">
          <button className={`rounded-md px-2.5 py-1 ${raw === null ? "bg-white font-medium shadow-xs" : ""}`} 
            onClick={() => {
              if (raw === null) return;
              try {
                setCv(JSON.parse(raw));
                setRaw(null);
              } catch {
                setMsg({ ok: false, text: "Fix the JSON first" });
              }
            }}
          >
            Form
          </button>
          <button className={`rounded-md px-2.5 py-1 ${raw !== null ? "bg-white font-medium shadow-xs" : ""}`} onClick={() => setRaw(JSON.stringify(cv, null, 2))}>
            Raw JSON
          </button>
        </div>
        <div className="flex items-center gap-3">
          {msg && <span className={`text-xs ${msg.ok ? "text-emerald-700" : "text-red-600"}`}>{msg.text}</span>}
          <button className="btn btn-primary" onClick={save} disabled={pending}>
            {pending && <Loader2 className="size-3.5 animate-spin" />} {saveLabel}
          </button>
        </div>
      </div>

      {raw !== null ? (
        <textarea className="input min-h-[600px] font-mono text-xs" value={raw} onChange={(e) => setRaw(e.target.value)} />
      ) : (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" value={cv.name} onChange={(v) => set("name", v)} />
            <Field label="Headline" value={cv.headline} onChange={(v) => set("headline", v)} />
            <Field label="Email" value={cv.contact.email} onChange={(v) => set("contact", { ...cv.contact, email: v })} />
            <Field label="Phone" value={cv.contact.phone} onChange={(v) => set("contact", { ...cv.contact, phone: v })} />
            <Field label="Location" value={cv.contact.location} onChange={(v) => set("contact", { ...cv.contact, location: v })} />
            <Field
              label="Links (label | url, one per line)"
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
          <Field label="Summary" textarea rows={4} value={cv.summary} onChange={(v) => set("summary", v)} />

          <div>
            <div className="label">Experience</div>
            <div className="space-y-3">
              {cv.experience.map((e, i) => (
                <div key={i} className="rounded-lg border border-zinc-200 p-3">
                  <div className="mb-2 text-sm font-medium">
                    {e.title} · {e.company} <span className="font-normal text-zinc-500">({e.start} – {e.end})</span>
                  </div>
                  <Field
                    label="Bullets (one per line)"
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
              <div className="label">Projects</div>
              <div className="space-y-3">
                {cv.projects.map((p, i) => (
                  <div key={i} className="rounded-lg border border-zinc-200 p-3">
                    <div className="mb-2 text-sm font-medium">{p.name}</div>
                    <Field
                      label="Bullets (one per line)"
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

          <Field
            label="Skills (Category: a, b, c — one group per line)"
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
            <Field label="Certifications (one per line)" textarea rows={3} value={cv.certifications.join("\n")} onChange={(v) => set("certifications", lines(v))} />
            <Field label="Achievements (one per line)" textarea rows={3} value={cv.achievements.join("\n")} onChange={(v) => set("achievements", lines(v))} />
            <Field label="Languages (one per line)" textarea rows={3} value={cv.languages.join("\n")} onChange={(v) => set("languages", lines(v))} />
          </div>
          <p className="text-xs text-zinc-500">Edit roles, dates, education and project details in Raw JSON.</p>
        </div>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  textarea,
  rows = 3,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  textarea?: boolean;
  rows?: number;
}) {
  return (
    <div>
      <label className="label">{label}</label>
      {textarea ? (
        <textarea className="input text-sm" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input className="input" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  );
}

export function TextDocEditor({ initial, onSave }: { initial: string; onSave: (text: string) => Promise<{ ok: boolean; error?: string }> }) {
  const [text, setText] = useState(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <textarea className="input min-h-[320px] text-sm leading-relaxed" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex items-center justify-end gap-3">
        {msg && <span className="text-xs text-zinc-500">{msg}</span>}
        <CopyButton text={text} />
        <button
          className="btn btn-primary"
          disabled={pending || text === initial}
          onClick={() =>
            start(async () => {
              const r = await onSave(text);
              setMsg(r.ok ? "Saved — PDF re-rendering" : (r.error ?? "Failed"));
            })
          }
        >
          {pending && <Loader2 className="size-3.5 animate-spin" />} Save
        </button>
      </div>
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied ✓" : label}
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
                start(() => onChange([...next]));
              }}
            />
            <span className={state.has(i) ? "text-zinc-400 line-through" : ""}>{item}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}
