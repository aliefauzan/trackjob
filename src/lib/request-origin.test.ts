import { beforeEach, describe, expect, it, vi } from "vitest";
import { requestOrigin } from "./request-origin";

const req = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers });

beforeEach(() => {
  vi.stubEnv("TRACKJOB_APP_URL", "");
});

describe("requestOrigin", () => {
  it("uses the request URL when there are no proxy headers", () => {
    expect(requestOrigin(req("http://127.0.0.1:3000/auth/callback?code=1"))).toBe("http://127.0.0.1:3000");
  });

  it("prefers the Host header and forwarded protocol", () => {
    expect(requestOrigin(req("http://127.0.0.1:3210/auth/callback", { host: "jobs.example.com", "x-forwarded-proto": "https" }))).toBe("https://jobs.example.com");
  });

  it("takes the first value of comma-separated forwarded headers", () => {
    expect(requestOrigin(req("http://127.0.0.1:3210/", { "x-forwarded-host": "jobs.example.com, internal.proxy", "x-forwarded-proto": "https, http" }))).toBe("https://jobs.example.com");
  });

  it("ignores unknown forwarded protocols", () => {
    expect(requestOrigin(req("http://127.0.0.1:3210/", { host: "jobs.example.com", "x-forwarded-proto": "ftp" }))).toBe("http://jobs.example.com");
  });

  it("uses TRACKJOB_APP_URL for public traffic", () => {
    vi.stubEnv("TRACKJOB_APP_URL", "https://jobs.example.com/some/path");
    expect(requestOrigin(req("http://127.0.0.1:3210/", { host: "tunnel-internal:3210" }))).toBe("https://jobs.example.com");
  });

  it("keeps loopback origins local even when TRACKJOB_APP_URL is set", () => {
    vi.stubEnv("TRACKJOB_APP_URL", "https://jobs.example.com");
    expect(requestOrigin(req("http://localhost:3000/", { host: "localhost:3000" }))).toBe("http://localhost:3000");
    expect(requestOrigin(req("http://127.0.0.1:3000/", { host: "127.0.0.1:3000" }))).toBe("http://127.0.0.1:3000");
  });

  it("rejects an invalid TRACKJOB_APP_URL", () => {
    vi.stubEnv("TRACKJOB_APP_URL", "not a url");
    expect(() => requestOrigin(req("http://x/", { host: "jobs.example.com" }))).toThrow(/TRACKJOB_APP_URL/);
  });
});
