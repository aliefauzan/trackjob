import { afterEach, describe, expect, it, vi } from "vitest";
import { notifyConfigSchema } from "./config";
import { findTelegramChatId, sendTelegram } from "./notify";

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
