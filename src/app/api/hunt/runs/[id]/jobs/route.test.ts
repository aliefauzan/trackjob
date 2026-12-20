import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ user: vi.fn(), getRun: vi.fn(), listRunJobs: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: m.user }));
vi.mock("@/lib/hunt/store", () => ({ getRun: m.getRun, listRunJobs: m.listRunJobs }));

import { GET } from "./route";

const get = (id: string) => GET(new Request(`http://x/api/hunt/runs/${id}/jobs`), { params: Promise.resolve({ id }) });
const JOB = { id: 5, title: "Backend Engineer", company: "Acme", location: "Bali", score: 82, stage: "shortlisted", source_node: "kalibrr" };

beforeEach(() => {
  vi.resetAllMocks();
  m.user.mockResolvedValue({ id: "u1" });
  m.getRun.mockResolvedValue({ id: 3, kind: "hunt" });
  m.listRunJobs.mockResolvedValue([JOB]);
});

describe("GET /api/hunt/runs/[id]/jobs", () => {
  it("lists the run's jobs", async () => {
    const res = await get("3");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ jobs: [JOB] });
    expect(m.listRunJobs).toHaveBeenCalledWith(3);
  });

  it("401 without a user", async () => {
    m.user.mockResolvedValue(null);
    expect((await get("3")).status).toBe(401);
    expect(m.getRun).not.toHaveBeenCalled();
  });

  it("400 on a bad id, 404 on another owner's or a missing run", async () => {
    expect((await get("abc")).status).toBe(400);
    m.getRun.mockResolvedValue(null);
    expect((await get("9")).status).toBe(404);
    expect(m.listRunJobs).not.toHaveBeenCalled();
  });
});
