import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as { id: number; company: string; title: string; stage?: string; filter_reason?: string | null; scraped_at?: string }[] }));
vi.mock("./auth", () => ({ currentOwnerId: async () => "o" }));
// Answers "by title" with every row of that title, and "by id" with the one row.
vi.mock("./db", () => ({
  getDb: () => async (parts: TemplateStringsArray, ...args: unknown[]) =>
    parts.join("?").includes("lower(title)") ? db.rows.filter((r) => r.title.toLowerCase() === String(args[1]).toLowerCase()) : db.rows.filter((r) => r.id === args[1]),
}));

describe("findDuplicate", () => {
  beforeEach(() => {
    db.rows = [
      { id: 1, company: "Acme Labs", title: "Backend Engineer" },
      { id: 2, company: "PT. Contoh Teknologi, Tbk", title: "Backend Engineer" },
    ];
  });

  it("finds the same employer under another spelling", async () => {
    const { findDuplicate } = await import("./repo");
    expect((await findDuplicate("Contoh Teknologi", "backend engineer"))?.id).toBe(2);
    expect((await findDuplicate("Contoh Teknologi, PT", "Backend Engineer"))?.id).toBe(2);
    expect((await findDuplicate("Acme Labs", "Backend Engineer"))?.id).toBe(1);
  });

  it("a role that is open again is new; one you skipped or applied to, or the same old ad elsewhere, is not", async () => {
    const { findDuplicate } = await import("./repo");
    const old = { id: 3, company: "Acme Labs", title: "QA Engineer", scraped_at: "2026-10-01T00:00:00Z" };
    const found = async (row: object, postedAt?: string) => {
      db.rows = [{ ...old, ...row }];
      return (await findDuplicate("Acme Labs", "QA Engineer", postedAt))?.id;
    };
    for (const filter_reason of ["posted over 30 days ago", "posted more than 30 days ago", "LinkedIn: no longer accepting applications", "posting removed"]) {
      expect(await found({ stage: "skipped", filter_reason }, "2026-12-01"), filter_reason).toBeUndefined();
      expect(await found({ stage: "skipped", filter_reason }, "2026-09-20"), filter_reason).toBe(3);
      expect(await found({ stage: "skipped", filter_reason }), filter_reason).toBe(3);
    }
    expect(await found({ stage: "skipped", filter_reason: null }, "2026-12-01")).toBe(3);
    expect(await found({ stage: "skipped", filter_reason: 'title contains "Lead"' }, "2026-12-01")).toBe(3);
    expect(await found({ stage: "applied", filter_reason: null }, "2026-12-01")).toBe(3);
  });

  it("keeps another employer or another role apart", async () => {
    const { findDuplicate } = await import("./repo");
    expect(await findDuplicate("Contoh Digital", "Backend Engineer")).toBeUndefined();
    expect(await findDuplicate("Acme Labs", "Frontend Engineer")).toBeUndefined();
  });
});
