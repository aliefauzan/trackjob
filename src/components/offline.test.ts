import { afterEach, describe, expect, it, vi } from "vitest";
import { OFFLINE, reach, reachError, SIGNED_OUT } from "./offline";

describe("reach", () => {
  afterEach(() => vi.unstubAllGlobals());
  const probe = (answer: () => Promise<object>) => vi.stubGlobal("fetch", answer);

  it("says when you are signed out, instead of blaming the server", async () => {
    probe(async () => ({ redirected: true, url: "http://127.0.0.1:3000/login?next=%2Fapi%2Ftasks" }));
    expect(await reach(Promise.reject(new Error("An unexpected response was received from the server.")))).toEqual({ ok: false, error: SIGNED_OUT });
  });
  it("passes an answer on and turns a lost connection into a message", async () => {
    probe(async () => Promise.reject(new TypeError("Failed to fetch")));
    expect(await reach(Promise.resolve({ ok: true as const }))).toEqual({ ok: true });
    expect(await reach(Promise.reject(new TypeError("Failed to fetch")))).toEqual({ ok: false, error: OFFLINE });
  });
  it("lets a redirect through", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;push;/jobs;307;" });
    await expect(reach(Promise.reject(redirect))).rejects.toBe(redirect);
  });
  it("reads the message, also from an action that returns nothing", () => {
    expect(reachError(undefined)).toBeNull();
    expect(reachError({ ok: true })).toBeNull();
    expect(reachError({ ok: false, error: "x" })).toBe("x");
  });
});
