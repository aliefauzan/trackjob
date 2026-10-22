import { beforeEach, describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret } from "./secret";

const KEY = "unit-test-secret-key-that-is-long-enough-123456";

beforeEach(() => {
  vi.stubEnv("TRACKJOB_SECRET_KEY", KEY);
});

describe("encryptSecret / decryptSecret", () => {
  it("round-trips a value", () => {
    const token = encryptSecret("sk-live-abc123");
    expect(token.startsWith("enc:v1:")).toBe(true);
    expect(token).not.toContain("abc123");
    expect(decryptSecret(token)).toBe("sk-live-abc123");
  });

  it("uses a fresh IV for every encryption", () => {
    const a = encryptSecret("same");
    const b = encryptSecret("same");
    expect(a).not.toBe(b);
    expect(decryptSecret(a)).toBe("same");
    expect(decryptSecret(b)).toBe("same");
  });

  it("passes through values that were stored before encryption existed", () => {
    expect(decryptSecret("plain-old-key")).toBe("plain-old-key");
  });

  it("rejects tampered ciphertext (GCM auth tag)", () => {
    const token = encryptSecret("secret");
    const parts = token.split(":");
    const payload = parts[4];
    const flipped = (payload[0] === "A" ? "B" : "A") + payload.slice(1);
    expect(() => decryptSecret([...parts.slice(0, 4), flipped].join(":"))).toThrow();
  });

  it("rejects malformed tokens", () => {
    expect(() => decryptSecret("enc:v1:onlyone")).toThrow("Stored API key is invalid.");
  });

  it("refuses to decrypt with a different key", () => {
    const token = encryptSecret("secret");
    vi.stubEnv("TRACKJOB_SECRET_KEY", "another-key-that-is-also-long-enough-0000000");
    expect(() => decryptSecret(token)).toThrow();
  });

  it("requires a key of at least 32 characters", () => {
    vi.stubEnv("TRACKJOB_SECRET_KEY", "short");
    expect(() => encryptSecret("x")).toThrow(/TRACKJOB_SECRET_KEY/);
    vi.stubEnv("TRACKJOB_SECRET_KEY", "");
    expect(() => encryptSecret("x")).toThrow(/TRACKJOB_SECRET_KEY/);
  });
});
