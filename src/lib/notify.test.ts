import { afterEach, describe, expect, it, vi } from "vitest";
import { notifyConfigSchema } from "./config";
import { findTelegramChatId, notifyQueue, sendTelegram } from "./notify";
import * as repo from "./repo";
import { getConfig } from "./settings";

vi.mock("./repo", () => ({ listJobs: vi.fn() }));
vi.mock("./settings", () => ({ getConfig: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

describe("findTelegramChatId", () => {
  it("returns the chat id of the most recent message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      result: [
        { message: { chat: { id: 111 } } },
        { edited_message: {} },
        { message: { chat: { id: 222 } } },
      ],
    })));
    expect(await findTelegramChatId("token")).toBe("222");
  });

  it("returns null when nobody has messaged the bot yet", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ result: [] })));
    expect(await findTelegramChatId("token")).toBeNull();
  });

  it("surfaces Telegram API errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Unauthorized", { status: 401 })));
    await expect(findTelegramChatId("bad")).rejects.toThrow("Telegram 401");
  });
});

describe("sendTelegram", () => {
  it("refuses to send without a configured bot", async () => {
    await expect(sendTelegram("hi", notifyConfigSchema.parse({}))).rejects.toThrow("Set the bot token and chat id first.");
  });

  it("posts an HTML message to the configured chat", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await sendTelegram("<b>1 new</b>", notifyConfigSchema.parse({ telegramBotToken: "t0k", telegramChatId: "42" }));
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.telegram.org/bott0k/sendMessage");
    expect(JSON.parse(String(init.body))).toMatchObject({ chat_id: "42", text: "<b>1 new</b>", parse_mode: "HTML" });
  });
});

describe("notifyQueue", () => {
  const cfg = (publicUrl: string) => notifyConfigSchema.parse({ enabled: true, telegramBotToken: " t0k\n", telegramChatId: " 42 ", publicUrl });
  const sent = async (publicUrl: string, title = "Backend") => {
    vi.mocked(getConfig).mockResolvedValue(cfg(publicUrl) as never);
    vi.mocked(repo.listJobs).mockResolvedValue(Array.from({ length: 20 }, (_, i) => ({ id: i, title, company: "A & B", score: null, apply_type: "external" })) as never);
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await notifyQueue([1], () => {});
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    return { url, init, text: JSON.parse(String(init.body)).text as string };
  };

  it("stays under Telegram's limit when titles are whole posts", async () => {
    const { text, url } = await sent("", "🚀 <b>Hiring</b> ".repeat(200));
    expect(text.length).toBeLessThan(4096);
    expect(text).not.toContain("<b>Hiring");
    expect(url).toContain("/bott0k/");
  });

  it("speaks Indonesian and starts with the new ones, however low they score", async () => {
    vi.mocked(getConfig).mockResolvedValue(cfg("") as never);
    vi.mocked(repo.listJobs).mockResolvedValue(Array.from({ length: 25 }, (_, i) => ({ id: i, title: `Role ${i}`, company: "Acme", score: 90 - i, apply_type: "external" })) as never);
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await notifyQueue([24], () => {});
    const { text } = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(text.split("\n").slice(0, 4)).toEqual(["<b>1 lamaran baru siap lo cek</b>. Total 25 yang belum dikirim", "", "🆕 <b>66%</b> Role 24, Acme", "• <b>90%</b> Role 0, Acme"]);
    expect(text).toContain("Buka halaman Kirim");
  });

  it("makes a link that works from an address without https://", async () => {
    expect((await sent("tj.example.com/")).text).toContain('href="https://tj.example.com/lamaran/kirim"');
    expect((await sent("192.168.1.5:3000")).text).toContain('href="http://192.168.1.5:3000/lamaran/kirim"');
    expect((await sent('https://a.b/"x')).text).toContain("a.b/&quot;x/lamaran");
  });

  it("gives up on a Telegram that does not answer, and never throws", async () => {
    expect((await sent("")).init.signal).toBeInstanceOf(AbortSignal);
    vi.mocked(getConfig).mockRejectedValue(new Error("db gone"));
    const log = vi.fn();
    await notifyQueue([1], log);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("db gone"));
  });
});
