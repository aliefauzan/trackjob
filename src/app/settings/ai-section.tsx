"use client";

import { parseDocHome } from "@/lib/cv/doc-home";
import { BookOpen, ChartNoAxesColumn, ExternalLink, FileText, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { testLightweightAi, testWritingAi } from "@/app/actions";
import { Toggle } from "@/components/modal";
import { SettingRow } from "@/components/ui";
import type { LlmConfig, TailoringConfig } from "@/lib/config";
import { failureReason } from "@/lib/task-failure";
import { saveAi, saveSection } from "./actions";
import { Advanced, CardSection, CheckButton, Disclosure, NumberSelect, Rows, Segmented, Select, TextRow } from "./fields";
import { SettingsFrame, useDraft } from "./frame";
import { saveError } from "./sections";
import { AssistantPicker } from "@/components/assistant-picker";
import { ASSISTANTS } from "@/lib/llm/assistant-info";
import { SkillPicker, type SkillOptions } from "./skill-picker";

type Provider = LlmConfig["lightweightProvider"];
const ASSISTANT: Provider = "assistant";
const API: Provider = "openai_compatible";

const JOBS = (docs: boolean): [LucideIcon, string, string][] => [
  [ChartNoAxesColumn, "Nilai loker", "Bandingin isi loker sama CV lo"],
  [FileText, "Bikin CV dan surat lamaran", docs ? "Masuk ke tab baru di Google Docs" : "Jadi PDF yang siap diunduh"],
  [ExternalLink, "Isi form di Chrome", "Lo sendiri yang login dan klik kirim"],
  [BookOpen, "Siapin interview", "Riset perusahaan dan tebak pertanyaan"],
];

export function AiSection({ initialLlm, initialTailoring, keySaved, skills }: { initialLlm: LlmConfig; initialTailoring: TailoringConfig; keySaved: boolean; skills: SkillOptions }) {
  const { value, setValue, dirty: edited, base, markSaved, discard } = useDraft("ai", { llm: initialLlm, tailoring: initialTailoring });
  const { llm, tailoring } = value;
  const set = (p: Partial<LlmConfig>) => setValue((v) => ({ ...v, llm: { ...v.llm, ...p } }));
  const setModel = (p: Partial<{ light: string; writing: string }>) => {
    if (llm.assistant !== "claude") set({ assistantModels: { ...llm.assistantModels, [llm.assistant]: { ...llm.assistantModels[llm.assistant], ...p } } });
  };
  const setCv = (p: Partial<TailoringConfig>) => setValue((v) => ({ ...v, tailoring: { ...v.tailoring, ...p } }));

  // The key only ever travels to the server. What comes back is whether one is saved.
  const [apiKey, setApiKey] = useState("");
  const [hasKey, setHasKey] = useState(keySaved);
  const [removeKey, setRemoveKey] = useState(false);
  const lightApi = llm.lightweightProvider === API;
  const writingApi = llm.writingProvider === API;
  const [apiOpen, setApiOpen] = useState(lightApi || writingApi);
  const dirty = edited || apiKey !== "" || removeKey;

  const save = async () => {
    // Fields of a provider that is not used are hidden: a half-typed one must not block Save with an error nobody can see.
    const sent = {
      tailoring,
      llm: {
        ...llm,
        ...(lightApi ? {} : { lightweightApiModel: base.llm.lightweightApiModel, lightweightApiBaseUrl: base.llm.lightweightApiBaseUrl }),
        ...(writingApi ? {} : { writingApiModel: base.llm.writingApiModel, writingApiBaseUrl: base.llm.writingApiBaseUrl }),
      },
    };
    const a = await saveAi(base.llm, sent.llm, apiKey, removeKey);
    if (!a.ok) return { ok: false as const, error: saveError("llm", a.error) };
    // What was typed while the save ran stays, and is not saved yet.
    setApiKey((now) => (now === apiKey ? "" : now));
    setHasKey(!!a.keySaved);
    setRemoveKey(false);
    const b = await saveSection("tailoring", base.tailoring, tailoring);
    if (!b.ok) {
      markSaved({ llm, tailoring: base.tailoring }, { llm: a.value, tailoring: base.tailoring });
      return { ok: false as const, error: `Setelan asisten sudah kesimpan, setelan CV belum. ${saveError("tailoring", b.error)}` };
    }
    markSaved(value, { llm: a.value, tailoring: b.value });
    return { ok: true as const };
  };

  const test = (run: typeof testLightweightAi) => async () => {
    const res = await run();
    return res.ok ? { ok: true, text: `Jalan. ${res.message.split(":")[0]} sudah jawab.` } : { ok: false, text: failureReason(res.error) };
  };

  return (
    <SettingsFrame tab="ai" title="Mau pakai asisten apa?" sub="Pilih yang lo punya langganannya. Fitur TrackJob-nya sama" dirty={dirty} onSave={save} onDiscard={discard}>
      <AssistantPicker value={llm.assistant} onChange={(assistant) => set({ assistant })} />

      <CardSection title="Yang dikerjain asisten">
        <Rows>
          {JOBS(tailoring.cvHome === "docs").map(([Icon, title, sub]) => (
            <div key={title} className="flex items-center gap-3.5 border-t border-border py-3 first:border-t-0">
              <Icon aria-hidden className="size-5 shrink-0 text-[#45413f]" strokeWidth={1.7} />
              <div className="min-w-0">
                <div className="text-[15px] leading-[21px] font-semibold">{title}</div>
                <div className="text-[14px] leading-5 text-muted-foreground">{sub}</div>
              </div>
            </div>
          ))}
        </Rows>
      </CardSection>

      <CardSection title="CV lo">
        <Rows>
          <fieldset className="py-3.5">
            <legend className="float-left mb-2.5 w-full text-[15px] leading-[21px] font-semibold">CV disimpan di</legend>
            <div className="clear-both grid gap-2.5 sm:grid-cols-2">
              {([
                ["docs", "Google Docs", "Asisten bikin tab baru di dokumen CV lo. Asistennya harus bisa buka Google Docs."],
                ["pdf", "PDF", "TrackJob bikin file PDF sendiri. Jalan di semua asisten."],
              ] as const).map(([v, name, text]) => (
                <label key={v} className={`flex cursor-pointer gap-3 rounded-[14px] border p-4 ${tailoring.cvHome === v ? "border-foreground" : "border-border hover:border-border-strong"}`}>
                  <input type="radio" name="cv-home" className="mt-[3px] size-4 shrink-0" checked={tailoring.cvHome === v} onChange={() => setCv({ cvHome: v })} />
                  <span>
                    <span className="block text-[15px] leading-[21px] font-semibold">{name}</span>
                    <span className="block text-[14px] leading-5 text-muted-foreground">{text}</span>
                  </span>
                </label>
              ))}
            </div>
            {tailoring.cvHome === "docs" && (
              <div className="mt-3.5">
                <label className="label" htmlFor="cv-doc-url">Link Google Docs lo</label>
                <input id="cv-doc-url" type="text" inputMode="url" className="input" value={tailoring.cvDocUrl} onChange={(e) => setCv({ cvDocUrl: e.target.value })} placeholder="https://docs.google.com/document/d/…/edit?tab=t.…" />
                {tailoring.cvDocUrl.trim() && !parseDocHome(tailoring.cvDocUrl) && <p role="alert" className="mt-1.5 text-[14px] leading-5 text-destructive">Itu bukan link Google Docs.</p>}
                <p className="mt-1.5 text-[14px] leading-5 text-muted-foreground">Buka tab CV lo yang paling lengkap, lalu salin alamatnya dari browser. Kalau kosong, dipakai yang di .env.local.</p>
              </div>
            )}
          </fieldset>
          <SettingRow title="Revisi CV otomatis" sub={tailoring.portfolioDir.trim() ? "Sampai semua syarat kebahas" : "Cuma jalan kalau Folder portfolio di Lanjutan diisi"}>
            <NumberSelect label="Revisi CV otomatis" className="w-[170px]" values={[0, 1, 2, 3, 4, 5]} text={(n) => (n ? `Maksimal ${n} kali` : "Nggak direvisi")} value={tailoring.maxRevisions} onChange={(v) => setCv({ maxRevisions: v })} />
          </SettingRow>
          <Disclosure title="Skill lain yang lo punya" sub={`${tailoring.extraSkills.length ? `${tailoring.extraSkills.length} dipilih` : "Belum ada yang dipilih"}. Buat yang belum kelihatan di CV`}>
            <SkillPicker options={skills} value={tailoring.extraSkills} onChange={(v) => setCv({ extraSkills: v })} />
          </Disclosure>
        </Rows>
      </CardSection>

      <CardSection title="Pilihan lain">
        <Rows>
          {lightApi
            ? <TextRow title="Model buat nilai loker" sub="Nama model persis dari penyedia API lo" mono placeholder="gpt-5-nano" value={llm.lightweightApiModel} onChange={(v) => set({ lightweightApiModel: v })} />
            : llm.assistant === "claude"
              ? <TextRow title="Model buat nilai loker" sub="Yang murah dan cepat, misalnya haiku" list={["haiku", "sonnet", "opus"]} value={llm.scoringModel} onChange={(v) => set({ scoringModel: v })} />
              : <TextRow title="Model buat nilai loker" sub={`Kosong berarti model bawaan ${ASSISTANTS[llm.assistant].label}`} placeholder="Otomatis" value={llm.assistantModels[llm.assistant].light} onChange={(light) => setModel({ light })} />}
          {writingApi
            ? <TextRow title="Model buat nulis" sub="Nama model persis dari penyedia API lo" mono placeholder="gpt-5.2" value={llm.writingApiModel} onChange={(v) => set({ writingApiModel: v })} />
            : llm.assistant === "claude"
              ? <TextRow title="Model buat nulis" sub="Yang paling pintar, misalnya sonnet atau opus" list={["sonnet", "opus", "haiku"]} value={llm.writingModel} onChange={(v) => set({ writingModel: v })} />
              : <TextRow title="Model buat nulis" sub={`Kosong berarti model bawaan ${ASSISTANTS[llm.assistant].label}`} placeholder="Otomatis" value={llm.assistantModels[llm.assistant].writing} onChange={(writing) => setModel({ writing })} />}
          <SettingRow title="Bahasa dokumen" sub={llm.documentLanguage === "auto" ? "Ikut bahasa di loker" : "Nggak ikut bahasa di loker"}>
            <Select label="Bahasa dokumen" className="w-[170px]" options={[["auto", "Otomatis"], ["id", "Selalu Indonesia"], ["en", "Selalu Inggris"]]} value={llm.documentLanguage} onChange={(v) => set({ documentLanguage: v })} />
          </SettingRow>
          <SettingRow title="Pakai API key sendiri" sub={hasKey && !removeKey ? "Key tersimpan di server" : "Buat yang nggak punya langganan"}>
            <button type="button" className="btn" aria-expanded={apiOpen} onClick={() => setApiOpen(!apiOpen)}>{apiOpen ? "Tutup" : hasKey ? "Atur key" : "Tambah key"}</button>
          </SettingRow>
          {apiOpen && (
            <div className="mb-3.5 rounded-[14px] bg-muted px-4 py-1.5">
              <div className="py-3.5">
                <label className="label" htmlFor="api-key">API key</label>
                <input id="api-key" type="password" autoComplete="off" className="input font-mono text-[13px]" placeholder={hasKey && !removeKey ? "Sudah tersimpan. Isi buat ganti" : "Tempel API key"} value={apiKey}
                  onChange={(e) => { setApiKey(e.target.value); if (e.target.value) setRemoveKey(false); }} />
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 text-[13px] leading-[18px] text-muted-foreground">
                  <span role="status">{removeKey ? "Key dihapus waktu lo klik Simpan." : hasKey ? "Key disimpan terenkripsi di server, dan nggak pernah dikirim balik ke browser." : "Belum ada key tersimpan."}</span>
                  {hasKey && <button type="button" className="link min-h-10" onClick={() => { setRemoveKey(!removeKey); setApiKey(""); }}>{removeKey ? "Batal hapus" : "Hapus key"}</button>}
                </div>
              </div>
              <SettingRow title="Nilai loker dan pesan pendek pakai">
                <Segmented label="Nilai loker dan pesan pendek pakai" options={[[ASSISTANT, "Asisten"], [API, "API key"]]} value={llm.lightweightProvider} onChange={(v) => set({ lightweightProvider: v })} />
              </SettingRow>
              {lightApi && <TextRow title="Alamat API buat nilai loker" sub="Yang cocok sama OpenAI chat completions" mono value={llm.lightweightApiBaseUrl} onChange={(v) => set({ lightweightApiBaseUrl: v })} />}
              <SettingRow title="CV, surat, dan riset pakai">
                <Segmented label="CV, surat, dan riset pakai" options={[[ASSISTANT, "Asisten"], [API, "API key"]]} value={llm.writingProvider}
                  // Switching over starts from the address and model already filled in for rating.
                  onChange={(v) => set({ writingProvider: v, ...(v === API && !writingApi ? { writingApiBaseUrl: llm.lightweightApiBaseUrl, writingApiModel: llm.lightweightApiModel } : {}) })} />
              </SettingRow>
              {writingApi && <TextRow title="Alamat API buat nulis" sub="Yang cocok sama OpenAI Responses. Riset interview bisa buka web kalau modelnya bisa" mono value={llm.writingApiBaseUrl} onChange={(v) => set({ writingApiBaseUrl: v })} />}
            </div>
          )}
          <div className="border-t border-border py-3.5">
            <label className="label" htmlFor="standing">Pesan tetap buat asisten</label>
            <textarea id="standing" className="input" rows={3} placeholder="Misalnya: CV maksimal 2 halaman. Jangan klaim skill yang belum ada buktinya." value={llm.extraInstructions} onChange={(e) => set({ extraInstructions: e.target.value })} />
          </div>
        </Rows>
      </CardSection>

      <Advanced sub="Tes koneksi, folder portfolio, dan alamat program">
        <SettingRow title="Tes model buat nilai loker" sub="Kirim satu pertanyaan kecil"><CheckButton dirty={dirty} run={test(testLightweightAi)}>Tes</CheckButton></SettingRow>
        <SettingRow title="Tes model buat nulis" sub="Kirim satu pertanyaan kecil"><CheckButton dirty={dirty} run={test(testWritingAi)}>Tes</CheckButton></SettingRow>
        <TextRow title="Folder portfolio" sub="Yang isinya .claude/skills/job-apply-cv dan src/data. Kosong berarti CV dibikin dari CV utama di Profil, tanpa cek syarat" mono placeholder="/Users/nama/portfolio" value={tailoring.portfolioDir} onChange={(v) => setCv({ portfolioDir: v })} />
        <TextRow title="Alamat program Claude" mono value={llm.cliPath} onChange={(v) => set({ cliPath: v })} />
        <TextRow title="Alamat program Codex" mono value={llm.codexCliPath} onChange={(v) => set({ codexCliPath: v })} />
        <TextRow title="Alamat program Antigravity" mono value={llm.antigravityCliPath} onChange={(v) => set({ antigravityCliPath: v })} />
        <SettingRow title="Abaikan setelan Claude di laptop" sub={<>Disaranin nyala. File <code className="font-mono text-[13px]">~/.claude/settings.json</code> bisa bikin Claude pakai API lain, bukan langganan lo</>}>
          <Toggle label="Abaikan setelan Claude di laptop" on={llm.ignoreUserSettings} onChange={(v) => set({ ignoreUserSettings: v })} />
        </SettingRow>
      </Advanced>
    </SettingsFrame>
  );
}
