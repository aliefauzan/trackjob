"use client";

import { fullLink } from "@/lib/cv/safe-href";
import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { saveApplicant } from "@/app/actions";
import { MenuBack } from "@/components/menu-back";
import { Toggle } from "@/components/modal";
import { ProfileTabs } from "@/components/profile-tabs";
import { PageHead } from "@/components/ui";
import { useUnsaved } from "@/components/use-unsaved";
import { mergeEdits, type ApplicantConfig } from "@/lib/config";

type TextKey = { [K in keyof ApplicantConfig]: ApplicantConfig[K] extends string ? K : never }[keyof ApplicantConfig];
interface FieldDef {
  key: TextKey;
  label: string;
  placeholder?: string;
  type?: string;
  autoComplete?: string;
  wide?: boolean;
  /** A web address. Typed text, not type="url": the browser would refuse "github.com/x", which is how CVs write it. */
  link?: boolean;
}

const CONTACT: FieldDef[] = [
  { key: "fullName", label: "Nama lengkap", autoComplete: "name" },
  { key: "email", label: "Email", type: "email", autoComplete: "email" },
  { key: "phone", label: "Nomor HP", placeholder: "misal +62 812 0000 0000", type: "tel", autoComplete: "tel" },
  { key: "city", label: "Kota sekarang", placeholder: "misal Jakarta", autoComplete: "address-level2" },
  { key: "linkedinUrl", label: "LinkedIn", link: true },
  { key: "githubUrl", label: "GitHub", link: true },
  { key: "portfolioUrl", label: "Portfolio", link: true, wide: true },
];

const WORK: FieldDef[] = [
  { key: "yearsOfExperience", label: "Pengalaman", placeholder: "misal 3 tahun" },
  { key: "expectedSalary", label: "Gaji yang diharapkan", placeholder: "misal 15000000" },
  { key: "availableFrom", label: "Bisa mulai", placeholder: "misal Sekarang, atau Januari 2027" },
  { key: "noticePeriod", label: "Masa notice", placeholder: "misal 1 bulan" },
  { key: "englishLevel", label: "Level bahasa Inggris", placeholder: "misal IELTS 7.0" },
];

/** The details every application form asks for. Answers for English forms stay in English. */
export function ApplicantForm({ initial, answers }: { initial: ApplicantConfig; answers: number }) {
  const [value, setValue] = useState(initial);
  /** What is stored as far as this form knows. */
  const [base, setBase] = useState(initial);
  // Kept as typed: splitting on every key would eat the space after a comma.
  const [places, setPlaces] = useState(initial.preferredLocations.join(", "));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const current = JSON.stringify([value, places]);
  const { dirty, markSaved } = useUnsaved(current);
  const set = (patch: Partial<ApplicantConfig>) => setValue((v) => ({ ...v, ...patch }));

  const save = () =>
    start(async () => {
      const text = Object.fromEntries([...CONTACT, ...WORK].map((f) => [f.key, f.link ? fullLink(value[f.key]) : value[f.key].trim()]));
      const res = await saveApplicant(base, { ...value, ...text, preferredLocations: places.split(",").map((s) => s.trim()).filter(Boolean) }).catch(() => ({ ok: false as const, error: "TrackJob nggak bisa dihubungi" }));
      setMsg(res.ok ? { ok: true, text: "Tersimpan" } : { ok: false, text: `Gagal disimpan: ${res.error.slice(0, 200)}` });
      if (res.ok) {
        const saved = res.value;
        const at = saved.preferredLocations.join(", ");
        // What was typed while the save ran stays, and is not saved yet.
        setValue((now) => mergeEdits(value, now, saved));
        setBase(saved);
        setPlaces((now) => (now === places ? at : now));
        markSaved(JSON.stringify([saved, at]));
      }
    });

  const field = (f: FieldDef, className = "") => (
    <div key={f.key} className={className}>
      <label className="label" htmlFor={`applicant-${f.key}`}>{f.label}</label>
      <input id={`applicant-${f.key}`} type={f.type} pattern={f.type === "email" ? ".+@.+\\..+" : undefined} title={f.type === "email" ? "Tulis lengkap, misal nama@gmail.com" : undefined} inputMode={f.link ? "url" : undefined} autoComplete={f.autoComplete} value={value[f.key]} placeholder={f.placeholder} onChange={(e) => set({ [f.key]: e.target.value })} className="input" />
    </div>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <MenuBack />
      <PageHead
        title="Data diri"
        sub="Dipakai buat ngisi form dan kontak di CV"
        actions={
          <>
            <span role="status" className={`text-[14px] leading-5 empty:-mr-2 ${msg && !msg.ok ? "text-destructive" : dirty && !pending ? "text-warning" : "text-success"}`}>{msg && !msg.ok ? msg.text : dirty && !pending ? "Belum disimpan" : msg?.text}</span>
            <button className="btn btn-primary" disabled={pending}>
              {pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Simpan
            </button>
          </>
        }
      />
      <ProfileTabs active="data" answers={answers} />
      <div className="space-y-6">
        <fieldset className="card p-5 lg:p-6">
          <legend className="contents"><span className="h-section">Kontak</span></legend>
          <div className="mt-4 grid gap-x-3.5 gap-y-[18px] sm:grid-cols-2 lg:grid-cols-3">{CONTACT.map((f) => field(f, f.wide ? "sm:col-span-full" : ""))}</div>
        </fieldset>
        <fieldset className="card p-5 lg:p-6">
          <legend className="contents"><span className="h-section">Kerja</span></legend>
          <div className="mt-4 grid gap-x-3.5 gap-y-[18px] sm:grid-cols-2 lg:grid-cols-3">
            {WORK.map((f) => field(f))}
            <div>
              <label className="label" htmlFor="applicant-places">Kota lain yang lo mau</label>
              <input id="applicant-places" value={places} onChange={(e) => setPlaces(e.target.value)} placeholder="misal Bandung, Singapura" className="input" />
            </div>
          </div>
          <div className="mt-5 flex items-center justify-between gap-4 border-t border-border pt-5">
            <div>
              <div className="text-[15px] leading-[21px] font-semibold">Mau pindah kota buat kerja di kantor</div>
              <p className="text-[14px] leading-5 text-muted-foreground">Loker di kota lain nggak dianggap kurang cocok</p>
            </div>
            <Toggle label="Mau pindah kota buat kerja di kantor" on={value.willingToRelocate} onChange={(willingToRelocate) => set({ willingToRelocate })} />
          </div>
        </fieldset>
      </div>
    </form>
  );
}
