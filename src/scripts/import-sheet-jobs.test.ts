import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/db", () => ({ getDb: vi.fn(), closeDb: vi.fn(), DATA_DIR: "/tmp" }));
vi.mock("../lib/repo", () => ({}));
vi.mock("../lib/settings", () => ({ getConfig: vi.fn() }));
const { identify } = await import("./import-sheet-jobs");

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
