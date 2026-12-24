import { describe, expect, it } from "vitest";
import { OFFLINE, reach, reachError } from "./offline";

describe("reach", () => {
  it("passes an answer on and turns a lost connection into a message", async () => {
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
