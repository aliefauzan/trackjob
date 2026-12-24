"use client";

import { Loader2 } from "lucide-react";
import { useState, useTransition } from "react";
import { lookupTelegramChatId, testTelegram } from "@/app/actions";
import { Toggle } from "@/components/modal";
import { SiteLogo } from "@/components/site-logo";
import { Chip, SettingRow } from "@/components/ui";
import type { NotifyConfig } from "@/lib/config";
import { saveSection } from "./actions";
import { CardSection, CheckButton, Disclosure, Rows } from "./fields";
import { SettingsFrame, useDraft } from "./frame";
import { saveError } from "./sections";

/** Telegram and our own checks answer in English. */
function telegramError(error: string): string {
  if (/bot token and chat id/i.test(error)) return "Isi token bot dan ID chat dulu.";
  if (/Telegram 40[14]/.test(error)) return "Token bot-nya salah. Salin ulang dari BotFather.";
  if (/chat not found/i.test(error)) return "ID chat-nya nggak ketemu. Kirim /start ke bot lo, lalu cari lagi.";
  if (/fetch failed|network|timeout|aborted/i.test(error)) return "Nggak bisa nyambung ke Telegram. Cek internet lo.";
  return error.slice(0, 200);
}

export function NotificationsSection({ initial }: { initial: NotifyConfig }) {
  const { value: cfg, setValue: set, dirty, base, markSaved, discard } = useDraft("notifications", initial);
  const patch = (p: Partial<NotifyConfig>) => set((c) => ({ ...c, ...p }));
  const connected = !!(cfg.telegramBotToken.trim() && cfg.telegramChatId.trim());
  const [finding, start] = useTransition();
  const [found, setFound] = useState<{ ok: boolean; text: string } | null>(null);

  return (
    <SettingsFrame
      tab="notifications"
      title="Mau dikabarin lewat mana?"
      sub="TrackJob kirim pesan kalau ada lamaran yang siap lo cek"
      dirty={dirty}
      onDiscard={discard}
      onSave={async () => {
        const res = await saveSection("notify", base, cfg);
        if (res.ok) markSaved(cfg, res.value);
        return res.ok ? res : { ok: false, error: saveError("notify", res.error) };
      }}
    >
      <section className="card p-5 lg:p-6">
        <div className="flex items-center gap-3.5">
          <SiteLogo name="Telegram" size={48} />
          <div className="min-w-0 flex-1">
            <h2 className="h-section">Telegram</h2>
            <p className="text-[14px] leading-5 text-muted-foreground">{!connected ? "Belum disambungkan" : cfg.enabled ? "Nyala" : "Tersambung, tapi mati"}</p>
          </div>
          <Toggle label="Kirim kabar lewat Telegram" on={cfg.enabled} onChange={(v) => patch({ enabled: v })} />
        </div>
        <div className="mt-5 grid gap-x-3.5 gap-y-5 sm:grid-cols-2">
          <label className="block"><span className="label">Token bot</span>
            <input className="input" type="password" autoComplete="off" placeholder="Tempel token dari BotFather" value={cfg.telegramBotToken} onChange={(e) => patch({ telegramBotToken: e.target.value })} />
          </label>
          <div>
            <label className="label" htmlFor="chat-id">ID chat</label>
            <div className="flex gap-2">
              <input id="chat-id" className="input" placeholder="Misalnya 123456789" value={cfg.telegramChatId} onChange={(e) => patch({ telegramChatId: e.target.value })} />
              <button type="button" className="btn h-10" disabled={finding || !cfg.telegramBotToken.trim()} onClick={() => start(async () => {
                const res = await lookupTelegramChatId(cfg.telegramBotToken);
                if (res.ok) patch({ telegramChatId: res.chatId });
                setFound(res.ok ? { ok: true, text: "Ketemu. Jangan lupa Simpan." } : { ok: false, text: telegramError(res.error) });
              })}>{finding && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Cari ID</button>
            </div>
            <p role="status" className={`mt-1.5 text-[13px] leading-[18px] empty:hidden ${found?.ok ? "text-success" : "text-destructive"}`}>{found?.text}</p>
          </div>
          <div className="sm:col-span-2">
            <label className="label" htmlFor="public-url">Alamat TrackJob dari HP</label>
            <input id="public-url" className="input" type="url" placeholder="https://tj.example.com" value={cfg.publicUrl} onChange={(e) => patch({ publicUrl: e.target.value })} aria-describedby="public-url-hint" />
            <p id="public-url-hint" className="mt-1.5 text-[13px] leading-[18px] text-muted-foreground">Dipakai buat link di pesan. Kosongin kalau cuma dibuka di laptop.</p>
          </div>
        </div>
        <div className="mt-3"><Disclosure title="Cara nyambunginnya">
          <ol className="list-decimal space-y-1 pl-5 text-[14px] leading-5 text-muted-foreground">
            <li>Di Telegram, kirim /newbot ke @BotFather. Salin token yang dia kasih ke sini.</li>
            <li>Buka bot baru lo, kirim /start, lalu klik Cari ID di sini.</li>
            <li>Klik Simpan, lalu Kirim pesan tes.</li>
          </ol>
        </Disclosure></div>
        <div className="mt-3">
          <CheckButton dirty={dirty} className="btn btn-lg" run={async () => {
            const res = await testTelegram();
            return res.ok ? { ok: true, text: "Terkirim. Cek Telegram lo." } : { ok: false, text: telegramError(res.error) };
          }}>Kirim pesan tes</CheckButton>
        </div>
      </section>

      <CardSection title="Kabarin gw soal">
        <Rows>
          {/* The only thing TrackJob sends today, so it follows the Telegram switch. */}
          <SettingRow title="Lamaran siap dicek" sub="Setelah pencarian terjadwal selesai dan CV-nya jadi">
            <Chip tone={cfg.enabled && connected ? "green" : "gray"}>{cfg.enabled && connected ? "Dikirim" : "Nggak dikirim"}</Chip>
          </SettingRow>
        </Rows>
      </CardSection>
    </SettingsFrame>
  );
}
