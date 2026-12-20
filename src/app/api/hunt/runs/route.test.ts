import { beforeEach, describe, expect, it, vi } from "vitest";
import { searchConfigSchema } from "@/lib/config";

const m = vi.hoisted(() => ({ user: vi.fn(), activeRun: vi.fn(), listRuns: vi.fn(), getConfig: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: m.user }));
vi.mock("@/lib/hunt/store", () => ({ activeRun: m.activeRun, listRuns: m.listRuns }));
vi.mock("@/lib/settings", () => ({ getConfig: m.getConfig }));

import { GET } from "./route";

beforeEach(() => {
  vi.resetAllMocks();
  m.user.mockResolvedValue({ id: "u1" });
  m.activeRun.mockResolvedValue(null);
  m.listRuns.mockResolvedValue([]);
  m.getConfig.mockResolvedValue(searchConfigSchema.parse({}));
});

describe("GET /api/hunt/runs", () => {
  it("draws the hunt when idle, the active kind otherwise", async () => {
    const idle = await (await GET()).json();
    expect(idle.active).toBeNull();
    expect(idle.nodes.map((n: { id: string }) => n.id)).not.toContain("expire");
    m.activeRun.mockResolvedValue({ id: 3, kind: "pipeline" });
    const busy = await (await GET()).json();
    expect(busy.nodes.map((n: { id: string }) => n.id)).toContain("expire");
  });

  it("401 without a user", async () => {
    m.user.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect(m.activeRun).not.toHaveBeenCalled();
  });
});
