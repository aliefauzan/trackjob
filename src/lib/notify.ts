import * as repo from "./repo";
import { getConfig } from "./settings";
import type { NotifyConfig } from "./config";

/**
 * Telegram pings from the worker. One message per pipeline run at most, and only
 * when there is something to act on, so the bot never turns into noise.
 */

/** Telegram that does not answer must not hold up the worker: this runs at the end of a search. */
const TIMEOUT_MS = 20_000;

const api = (token: string, method: string) => `https://api.telegram.org/bot${token}/${method}`;

export async function sendTelegram(text: string, cfg?: NotifyConfig): Promise<void> {
  cfg ??= await getConfig("notify");
  if (!cfg.telegramBotToken || !cfg.telegramChatId) throw new Error("Set the bot token and chat id first.");
  const res = await fetch(api(cfg.telegramBotToken, "sendMessage"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: cfg.telegramChatId, text, parse_mode: "HTML", disable_web_page_preview: true }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Telegram ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** Chat id of whoever last messaged the bot (you, after sending it /start). */
export async function findTelegramChatId(token: string): Promise<string | null> {
  const res = await fetch(api(token, "getUpdates"), { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Telegram ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { result?: { message?: { chat?: { id?: number } } }[] };
  const id = data.result?.reverse().find((u) => u.message?.chat?.id)?.message?.chat?.id;
  return id ? String(id) : null;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** Telegram refuses a message over 4096 characters, and titles from posts can be whole paragraphs. */
const short = (s: string) => esc(s.length > 120 ? `${Array.from(s).slice(0, 119).join("").trimEnd()}…` : s);

/** After a pipeline run: tell the user what's waiting to be sent. Never throws. */
export async function notifyQueue(newlyTailored: number[], log: (m: string) => void): Promise<void> {
  try {
    const cfg = await getConfig("notify");
    if (!cfg.enabled || !newlyTailored.length) return;
    const address = cfg.publicUrl.trim() || "http://localhost:3000";
    const scheme = /^https?:\/\//i.test(address) ? "" : /^(localhost|[\d.]+)(:|\/|$)/i.test(address) ? "http://" : "https://";
    const base = (scheme + address).replace(/\/+$/, "");
    const ready = await repo.listJobs({ stages: ["ready"], sort: "score", limit: 1000 });
    const fresh = new Set(newlyTailored);
    // The new ones first: they are why this message comes.
    const lines = [...ready.filter((j) => fresh.has(j.id)), ...ready.filter((j) => !fresh.has(j.id))]
      .slice(0, 8)
      .map((j) => `${fresh.has(j.id) ? "🆕" : "•"} <b>${j.score == null ? "–" : `${j.score}%`}</b> ${short(j.title)}, ${short(j.company)}${j.apply_type === "easy_apply" ? " (Easy Apply)" : ""}`);
    const text = [
      `<b>${newlyTailored.length} lamaran baru siap lo cek</b>. Total ${ready.length} yang belum dikirim`,
      "",
      ...lines,
      "",
      `<a href="${esc(base)}/lamaran/kirim">Buka halaman Kirim</a>`,
    ].join("\n");
    await sendTelegram(text, cfg);
  } catch (e) {
    log(`Telegram notification failed: ${(e as Error).message}`);
  }
}
