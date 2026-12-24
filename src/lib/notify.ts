import * as repo from "./repo";
import { getConfig } from "./settings";
import type { NotifyConfig } from "./config";

/**
 * Telegram pings from the worker. One message per pipeline run at most, and only
 * when there is something to act on, so the bot never turns into noise.
 */

const api = (token: string, method: string) => `https://api.telegram.org/bot${token}/${method}`;

export async function sendTelegram(text: string, cfg?: NotifyConfig): Promise<void> {
  cfg ??= await getConfig("notify");
  if (!cfg.telegramBotToken || !cfg.telegramChatId) throw new Error("Set the bot token and chat id first.");
  const res = await fetch(api(cfg.telegramBotToken, "sendMessage"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: cfg.telegramChatId, text, parse_mode: "HTML", disable_web_page_preview: true }),
  });
  if (!res.ok) throw new Error(`Telegram ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/** Chat id of whoever last messaged the bot (you, after sending it /start). */
export async function findTelegramChatId(token: string): Promise<string | null> {
  const res = await fetch(api(token, "getUpdates"));
  if (!res.ok) throw new Error(`Telegram ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { result?: { message?: { chat?: { id?: number } } }[] };
  const id = data.result?.reverse().find((u) => u.message?.chat?.id)?.message?.chat?.id;
  return id ? String(id) : null;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** After a pipeline run: tell the user what's waiting in the Approval Queue. Never throws. */
export async function notifyQueue(newlyTailored: number[], log: (m: string) => void): Promise<void> {
  const cfg = await getConfig("notify");
  if (!cfg.enabled || !newlyTailored.length) return;
  const base = (cfg.publicUrl.trim() || "http://localhost:3000").replace(/\/+$/, "");
  const ready = await repo.listJobs({ stages: ["ready"], sort: "score", limit: 20 });
  const fresh = new Set(newlyTailored);
  const lines = ready
    .slice(0, 8)
    .map((j) => `${fresh.has(j.id) ? "🆕" : "•"} <b>${j.score ?? "–"}</b> ${esc(j.title)} — ${esc(j.company)}${j.apply_type === "easy_apply" ? " (Easy Apply)" : ""}`);
  const text = [
    `<b>${newlyTailored.length} new application${newlyTailored.length > 1 ? "s" : ""} ready</b> · ${ready.length} waiting in total`,
    "",
    ...lines,
    "",
    `<a href="${base}/lamaran/kirim">Open the Approval Queue</a>`,
  ].join("\n");
  try {
    await sendTelegram(text, cfg);
  } catch (e) {
    log(`Telegram notification failed: ${(e as Error).message}`);
  }
}
