import { describe, expect, it } from "vitest";
import { cronToTimes, freeTimes, listTimes, timesToCron } from "./schedule";

describe("cronToTimes", () => {
  it.each([
    ["0 8,13,19 * * *", ["08.00", "13.00", "19.00"]],
    ["30 7 * * *", ["07.30"]],
    ["5 19,8 * * *", ["08.05", "19.05"]],
    ["0 */4 * * *", ["00.00", "04.00", "08.00", "12.00", "16.00", "20.00"]],
    ["0 8-10 * * *", ["08.00", "09.00", "10.00"]],
    ["0 8-20/6 * * *", ["08.00", "14.00", "20.00"]],
    ["  0   9  * * * ", ["09.00"]],
  ])("reads %s", (cron, times) => expect(cronToTimes(cron)).toEqual(times));

  it.each(["", "0 8 * * 1-5", "0 8 1 * *", "0,30 8 * * *", "*/15 * * * *", "0 0 8 * * *", "@daily", "0 25 * * *", "60 8 * * *", "0 8/4 * * *", "0 */0 * * *", "0 12-8 * * *", "0 8, * * *", "nonsense"])(
    "leaves %j alone",
    (cron) => expect(cronToTimes(cron)).toBeNull(),
  );
});

describe("timesToCron", () => {
  it("sorts and drops repeats", () => expect(timesToCron(["19.00", "08.00", "08.00"])).toBe("0 8,19 * * *"));
  it("keeps a shared minute", () => expect(timesToCron(["07.30", "18.30"])).toBe("30 7,18 * * *"));
  it.each([[[]], [["08.00", "13.30"]], [["24.00"]], [["8.00"]], [["08:00"]]])("refuses %j", (times) => expect(timesToCron(times as string[])).toBeNull());
  it("comes back to the same times", () => {
    for (const cron of ["0 8,13,19 * * *", "0 */4 * * *", "45 6-9 * * *"]) {
      const times = cronToTimes(cron)!;
      expect(cronToTimes(timesToCron(times)!)).toEqual(times);
    }
  });
});

it("offers the other hours at the same minute", () => {
  const free = freeTimes(["07.30", "18.30"]);
  expect(free).toHaveLength(22);
  expect(free).toContain("08.30");
  expect(free).not.toContain("07.30");
  expect(freeTimes([])).toContain("00.00");
});

it("joins times the way people say them", () => {
  expect(listTimes(["08.00"])).toBe("08.00");
  expect(listTimes(["08.00", "13.00"])).toBe("08.00 dan 13.00");
  expect(listTimes(["08.00", "13.00", "19.00"])).toBe("08.00, 13.00, dan 19.00");
});
