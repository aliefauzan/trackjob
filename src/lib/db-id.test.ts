import { expect, it } from "vitest";
import { isDbId } from "./db-id";

it("accepts only ids that fit the column", () => {
  expect([1, 2_147_483_647].map(isDbId)).toEqual([true, true]);
  expect([0, -1, 1.5, NaN, 2_147_483_648, 1e22].map(isDbId)).toEqual([false, false, false, false, false, false]);
});
