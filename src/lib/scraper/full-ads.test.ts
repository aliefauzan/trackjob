import { describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ updateJob: vi.fn(async () => {}), skipJob: vi.fn(async () => true) }));
vi.mock("../repo", () => m);
vi.mock("../db", () => ({ getDb: () => async () => [] }));
vi.mock("./chrome", () => ({
  openChrome: async () => ({
    close: async () => {},
    newPage: async () => ({ goto: async () => ({ status: () => 404 }), waitForSelector: async () => null, title: async () => "", evaluate: async (f: unknown) => (typeof f === "function" ? "" : null) }),
  }),
}));

const { closedReason, enrichFullAds } = await import("./full-ads");

describe("enrichFullAds", () => {
  it("leaves it to skipJob whether a closed job still waits for review: it can have been sent since the list was read", async () => {
    const job = { id: 7, source: "jobstreet", stage: "new", external_id: "1", url: "https://example.com", employment_type: null, salary: null, job_function: null };
    expect(await enrichFullAds([job], () => {})).toEqual({ updated: 0, closed: 1, failed: 0 });
    expect(m.skipJob).toHaveBeenCalledWith(7, "posting removed", "Expired: posting removed");
    expect(m.updateJob).not.toHaveBeenCalled();
  });
});

describe("closedReason", () => {
  it("treats a missing page as removed", () => {
    expect(closedReason(404, "404 Page Not Found | Jobstreet", "We couldn’t find that page")).toBe("posting removed");
    expect(closedReason(410, "", "")).toBe("posting removed");
  });

  it("reads Glints' closed title", () => {
    expect(closedReason(200, "iOS Developer Jobs at Asian Technology Solutions, (Closed) | Glints", "")).toBe("no longer accepting applications");
  });

  it("reads closed wording in English and Indonesian", () => {
    expect(closedReason(200, "", "Backend Golang\nThis job was closed\nNot Disclosed")).toBe("no longer accepting applications");
    expect(closedReason(200, "", "Junior Software Engineer\nLowongan ini telah ditutup")).toBe("no longer accepting applications");
    expect(closedReason(200, "", "Lowongan sudah ditutup")).toBe("no longer accepting applications");
    expect(closedReason(200, "Data Analyst Intern Job - Jobstreet", "This job is no longer advertised")).toBe("no longer accepting applications");
  });

  it("leaves an open posting alone", () => {
    expect(closedReason(200, "Backend Developer Jobs at Acme | Glints", "We work closely with the product team.")).toBeNull();
  });
});
