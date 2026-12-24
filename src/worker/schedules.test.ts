import { afterEach, describe, expect, it, vi } from "vitest";
import { scheduler } from "./schedules";

vi.mock("../lib/settings", () => ({ safeJson: (t: string) => JSON.parse(t) }));

const row = (cron: string, more: object = {}) => [{ owner_id: "owner-1", value: JSON.stringify({ enabled: true, cron, ...more }) }];
let s: ReturnType<typeof scheduler>;
afterEach(() => s.stop());

describe("scheduler", () => {
  it("comes back when a wrong schedule is changed to the old one again", () => {
    const log = vi.fn();
    s = scheduler(() => {}, log);
    s.sync(row("0 8 * * *"));
    expect(s.next("owner-1")).toBeInstanceOf(Date);
    s.sync(row("jam delapan"));
    s.sync(row("jam delapan"));
    expect(s.next("owner-1")).toBeNull();
    expect(log.mock.calls.filter(([m]) => m.startsWith("Invalid cron"))).toHaveLength(1);
    s.sync(row("0 8 * * *"));
    expect(s.next("owner-1")).toBeInstanceOf(Date);
  });

  it("keeps running when another automation value is out of range", () => {
    s = scheduler(() => {}, () => {});
    s.sync(row("0 8 * * *", { requestDelayMs: 100 }));
    expect(s.next("owner-1")).toBeInstanceOf(Date);
  });

  it("stops when it is switched off or the account is gone", () => {
    s = scheduler(() => {}, () => {});
    s.sync(row("0 8 * * *"));
    s.sync(row("0 8 * * *", { enabled: false }));
    expect(s.next("owner-1")).toBeNull();
    s.sync(row("0 8 * * *"));
    s.sync([]);
    expect(s.next("owner-1")).toBeNull();
  });
});
