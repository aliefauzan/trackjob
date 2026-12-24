import { describe, expect, it, vi } from "vitest";

const stored = [{ id: 1, stage: "new", url: "https://example.com/careers?gh_jid=1&utm_source=x" }, { id: 2, stage: "applied", url: "https://example.com/careers?gh_jid=2" }];
vi.mock("../lib/db", () => ({ getDb: () => async () => stored, closeDb: vi.fn(), DATA_DIR: "/tmp" }));
vi.mock("../lib/repo", () => ({}));
vi.mock("../lib/settings", () => ({ getConfig: vi.fn() }));
const { findByUrl, identify, postedToIso } = await import("./import-sheet-jobs");

describe("postedToIso", () => {
  it("reads weeks in Indonesian as weeks, not as minutes", () => {
    const now = new Date("2026-12-25T00:00:00Z");
    expect(postedToIso("2 minggu lalu", now)).toBe("2026-12-11T00:00:00.000Z");
    expect([postedToIso("5 min ago", now), postedToIso("5 menit lalu", now), postedToIso("5 mins", now)]).toEqual(Array(3).fill("2026-12-24T23:55:00.000Z"));
  });
});

describe("findByUrl", () => {
  it("finds the job that the query names, and no other on the same page", async () => {
    expect((await findByUrl("o", identify("https://example.com/careers?gh_jid=2&utm_source=mail").url))?.id).toBe(2);
    expect((await findByUrl("o", identify("https://example.com/careers?gh_jid=1").url))?.id).toBe(1);
    expect(await findByUrl("o", identify("https://example.com/careers?gh_jid=3").url)).toBeUndefined();
  });
});

describe("identify", () => {
  it("tells two jobs apart that differ only in the query", () => {
    const a = identify("https://id.example.com/viewjob?jk=aaa&utm_source=mail&from=alert");
    const b = identify("https://id.example.com/viewjob?jk=bbb");
    expect(a.url).toBe("https://id.example.com/viewjob?jk=aaa");
    expect(a.external_id).not.toBe(b.external_id);
  });
  it("still reads one job shared with other tracking as the same", () => {
    expect(identify("https://example.com/careers/1/?utm_campaign=x&trk=y")).toEqual(identify("https://example.com/careers/1"));
  });
});
