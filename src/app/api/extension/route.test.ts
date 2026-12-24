import { expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ listJobs: vi.fn<(filter: { limit: number }) => Promise<object[]>>() }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => ({ id: "o" }) }));
vi.mock("@/lib/settings", () => ({ getConfig: async () => ({ fullName: "Sari", email: "" }) }));
vi.mock("@/lib/repo", () => ({ listJobs: m.listJobs, latestPdfs: async () => [] }));

const { GET } = await import("./route");

it("offers every job that is ready to send, however many newer ones there are", async () => {
  const job = (id: number, stage: string) => ({ id, stage, title: `Job ${id}`, company: "Acme", url: "" });
  // The database gives the newest first and stops at the limit.
  const all = [...Array.from({ length: 200 }, (_, i) => job(i, "shortlisted")), job(900, "applied"), job(901, "ready")];
  m.listJobs.mockImplementation(async ({ limit }) => all.slice(0, limit));
  const res = await GET(new Request("http://127.0.0.1:3000/api/extension", { headers: { "x-trackjob-extension": "1" } }));
  const { jobs } = await res.json();
  expect(jobs).toHaveLength(202);
  expect(jobs[0]).toMatchObject({ id: 901, stage: "ready" });
  expect(jobs.at(-1)).toMatchObject({ stage: "applied" });
});
