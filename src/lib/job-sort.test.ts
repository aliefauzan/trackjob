import { describe, expect, it } from "vitest";
import { readSort, sortJobs } from "./job-sort";

describe("two sort columns", () => {
  const job = (id: number, posted: string, salary: string | null) => ({ id, title: `Job ${id}`, posted_at: posted, salary }) as never;
  it("orders each day's jobs by pay when sorting newest, then salary", () => {
    const rows = [
      job(1, "2026-12-03T09:00:00+08:00", "Rp 5 jt"),
      job(2, "2026-12-03T08:00:00+08:00", "Rp 12 jt"),
      job(3, "2026-12-02T10:00:00+08:00", "Rp 20 jt"),
      job(4, "2026-12-03T07:00:00+08:00", null),
    ];
    const ids = sortJobs(rows, "posted", "desc", { key: "salary", dir: "desc" }).map((j: { id: number }) => j.id);
    expect(ids).toEqual([2, 1, 4, 3]);
  });

  it("reads the second column from the URL and ignores a repeat of the first", () => {
    expect(readSort({ sort: "posted", dir: "desc", then: "salary" }, "score")).toEqual({ key: "posted", dir: "desc", then: { key: "salary", dir: "desc" } });
    expect(readSort({ sort: "posted", then: "posted" }, "score").then).toBeNull();
    expect(readSort({ sort: "posted", then: "bogus" }, "score").then).toBeNull();
  });
});
