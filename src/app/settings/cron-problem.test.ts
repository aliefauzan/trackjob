import { expect, it } from "vitest";
import { cronProblem } from "./cron-problem";

it.each(["0 8,13,19 * * *", "0 8 * * 1-5", "*/15 * * * *", "@daily", " 0 8 * * * ", "0 0 29 2 *"])("accepts %j", (cron) => expect(cronProblem(cron)).toBeNull());
it.each([
  ["", /nggak bisa dibaca/],
  ["jam 8", /nggak bisa dibaca/],
  ["0 25 * * *", /nggak bisa dibaca/],
  ["0 0 30 2 *", /nggak pernah jalan/],
  ["* 8 * * *", /terlalu rapat/],
  ["* * * * *", /terlalu rapat/],
  ["0,5 8 * * *", /terlalu rapat/],
  ["*/5 * * * * *", /terlalu rapat/],
])("refuses %j", (cron, why) => expect(cronProblem(cron)).toMatch(why));
