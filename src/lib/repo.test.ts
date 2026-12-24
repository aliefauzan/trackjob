import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as { id: number; company: string; title: string }[] }));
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

  it("keeps another employer or another role apart", async () => {
    const { findDuplicate } = await import("./repo");
    expect(await findDuplicate("Contoh Digital", "Backend Engineer")).toBeUndefined();
    expect(await findDuplicate("Acme Labs", "Frontend Engineer")).toBeUndefined();
  });
});
