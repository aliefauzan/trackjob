import { beforeEach, describe, expect, it, vi } from "vitest";
import { searchConfigSchema } from "@/lib/config";

const m = vi.hoisted(() => ({
  user: vi.fn(),
  activeRun: vi.fn(),
  pendingHuntTask: vi.fn(),
  enqueueTask: vi.fn(),
  getConfig: vi.fn(),
  owns: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: m.user }));
vi.mock("@/lib/hunt/store", () => ({ activeRun: m.activeRun, pendingHuntTask: m.pendingHuntTask }));
vi.mock("@/lib/repo", () => ({ enqueueTask: m.enqueueTask }));
vi.mock("@/lib/this-computer", () => ({ NOT_YOURS: "not yours", ownsThisComputer: m.owns }));
vi.mock("@/lib/settings", () => ({ getConfig: m.getConfig }));

import { POST } from "./route";

const post = (body: unknown) => POST(new Request("http://x/api/hunt/run", { method: "POST", body: JSON.stringify(body) }));
const RUN = { id: 7, kind: "hunt", origin: "schedule", started_at: "2026-12-21T05:00:00Z" };

beforeEach(() => {
  vi.resetAllMocks();
  m.user.mockResolvedValue({ id: "u1" });
  m.owns.mockResolvedValue(true);
  m.activeRun.mockResolvedValue(null);
  m.pendingHuntTask.mockResolvedValue(null);
  m.enqueueTask.mockResolvedValue(42);
  m.getConfig.mockResolvedValue(searchConfigSchema.parse({ queries: [{ keywords: "Akuntan" }], extraSources: { kalibrr: true } }));
});

describe("POST /api/hunt/run", () => {
  it("409 with the active run", async () => {
    m.activeRun.mockResolvedValue(RUN);
    const res = await post({ action: "hunt" });
    expect(res.status).toBe(409);
    const json = await res.json();
    expect(json.run.id).toBe(7);
    expect(json.error).toMatch(/^Another hunt is running \(run #7, started \d\d:\d\d from the schedule\)\.$/);
    expect(m.enqueueTask).not.toHaveBeenCalled();
  });

  it("409 while a hunt task is queued, so a second click starts no second hunt", async () => {
    m.pendingHuntTask.mockResolvedValue({ id: 31, type: "hunt", created_at: "2026-12-21T05:00:00Z" });
    for (const body of [{ action: "hunt" }, { action: "rate" }, { action: "source", node: "kalibrr" }]) {
      const res = await post(body);
      expect(res.status).toBe(409);
      expect((await res.json()).error).toBe("A hunt is queued (task #31) — waiting for the worker.");
    }
    expect(m.enqueueTask).not.toHaveBeenCalled();
  });

  it("202 when no run is active and no hunt task is waiting", async () => {
    const res = await post({ action: "hunt" });
    expect(res.status).toBe(202);
    expect(m.pendingHuntTask).toHaveBeenCalledTimes(1);
  });

  it("400 without any keyword, instead of a search that finds nothing", async () => {
    m.getConfig.mockResolvedValue(searchConfigSchema.parse({ queries: [{ keywords: "Akuntan", enabled: false }], extraSources: { kalibrr: true } }));
    const res = await post({ action: "hunt" });
    expect(res.status).toBe(400);
    expect((await res.json()).reason).toBe("keywords");
    expect(m.enqueueTask).not.toHaveBeenCalled();
    m.getConfig.mockResolvedValue(searchConfigSchema.parse({ extraSources: { keywords: ["Akuntan"] } }));
    expect((await post({ action: "hunt" })).status).toBe(202);
  });

  it("400 for a node with no Run button", async () => {
    expect((await post({ action: "source", node: "firecrawl" })).status).toBe(400);
    expect((await post({ action: "source", node: "linkedin_login" })).status).toBe(400);
    expect(m.enqueueTask).not.toHaveBeenCalled();
  });

  it("400 for a source that is off", async () => {
    expect((await post({ action: "source", node: "jobstreet" })).status).toBe(400);
  });

  it("202 and one hunt task", async () => {
    const res = await post({ action: "hunt", options: { within: "day" } });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ taskId: 42 });
    expect(m.enqueueTask).toHaveBeenCalledTimes(1);
    expect(m.enqueueTask).toHaveBeenCalledWith("hunt", { options: { within: "day" } });
  });

  it("rejects unknown option keys, bad within, bad node", async () => {
    expect((await post({ action: "hunt", options: { scrapeExtra: ["--pages", "999"] } })).status).toBe(400);
    expect((await post({ action: "hunt", options: { within: "999h" } })).status).toBe(400);
    expect((await post({ action: "hunt", options: { top: 51 } })).status).toBe(400);
    expect((await post({ action: "source", node: "nope" })).status).toBe(400);
    expect((await post({ action: "hunt", extra: 1 })).status).toBe(400);
    expect(m.enqueueTask).not.toHaveBeenCalled();
  });

  it("passes exactly the known option keys", async () => {
    const options = { within: "6h", top: 10, score: false, refilter: true };
    expect((await post({ action: "hunt", options })).status).toBe(202);
    expect(m.enqueueTask).toHaveBeenCalledWith("hunt", { options });
  });

  it("source enqueues hunt_source", async () => {
    expect((await post({ action: "source", node: "kalibrr", options: { within: "day" } })).status).toBe(202);
    expect(m.enqueueTask).toHaveBeenCalledWith("hunt_source", { node: "kalibrr", within: "day" });
  });

  it("maps refilter, enrich, rate", async () => {
    await post({ action: "refilter" });
    await post({ action: "enrich" });
    await post({ action: "rate" });
    expect(m.enqueueTask.mock.calls).toEqual([["refilter", {}], ["enrich", {}], ["score", { huntRun: true }]]);
  });

  it("opens no sign-in window for an account that does not own this computer", async () => {
    m.owns.mockResolvedValue(false);
    expect((await post({ action: "signin", site: "threads" })).status).toBe(403);
    expect(m.owns).toHaveBeenCalledWith("u1");
    expect(m.enqueueTask).not.toHaveBeenCalled();
  });

  it("signin runs beside an active run", async () => {
    m.activeRun.mockResolvedValue(RUN);
    expect((await post({ action: "signin", site: "threads" })).status).toBe(202);
    expect(m.enqueueTask).toHaveBeenCalledWith("signin", { site: "threads" });
    expect(m.activeRun).not.toHaveBeenCalled();
    expect(m.pendingHuntTask).not.toHaveBeenCalled();
  });

  it("400 for bad site, action, body", async () => {
    expect((await post({ action: "signin", site: "x" })).status).toBe(400);
    expect((await post({ action: "nope" })).status).toBe(400);
    expect((await post(null)).status).toBe(400);
  });

  it("401 without a user", async () => {
    m.user.mockResolvedValue(null);
    expect((await post({ action: "hunt" })).status).toBe(401);
    expect(m.enqueueTask).not.toHaveBeenCalled();
  });
});
