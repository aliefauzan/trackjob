import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { blocksEveryCall } from "./cli";
import { runOpenAiCompatibleResponses } from "./openai";
import { runOpenAiCompatible } from "./openai-compatible";

let server: http.Server;
let base: string;
/** The key decides what the fake provider does. */
beforeAll(async () => {
  server = http.createServer((req, res) => {
    const key = req.headers.authorization?.replace("Bearer ", "");
    if (key === "bad") res.writeHead(401).end('{"error":{"message":"Incorrect API key provided"}}');
    else if (key === "html") res.writeHead(200).end("<html>gateway</html>");
    else if (key === "stall") res.writeHead(200).write('{"choices":');
    else res.writeHead(200).end(JSON.stringify({ output_text: '{"ok":true}', choices: [{ message: { content: 'Sure: {"ok":true}' } }] }));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

describe.each([["chat completions", runOpenAiCompatible], ["responses", runOpenAiCompatibleResponses]])("API provider, %s", (_name, run) => {
  const call = (apiKey: string) => run({ apiKey, baseUrl: base, model: "m", system: "s", prompt: "p", schema: z.object({ ok: z.boolean() }), timeoutMs: 400 });
  it("answers", async () => expect(await call("good")).toEqual({ ok: true }));
  it("stops the queue for a missing or refused key", async () => {
    for (const key of ["", "bad"]) expect(blocksEveryCall(await call(key).catch((e) => e))).toBe(true);
  });
  it("keeps to its time limit when the answer never ends", async () => {
    await expect(call("stall")).rejects.toMatchObject({ kind: "timeout", message: expect.stringMatching(/timed out/) });
  });
  it("calls a page that is not JSON an unusable answer", async () => {
    await expect(call("html")).rejects.toMatchObject({ kind: "answer" });
  });
});
