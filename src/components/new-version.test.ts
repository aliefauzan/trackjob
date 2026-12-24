import { expect, it } from "vitest";
import { jsonAfterSave, newVersion } from "./new-version";

const [old, now] = ["2026-12-25T01:00:00.000Z", "2026-12-25T02:00:00.000Z"];

it("shows a new CV only in an editor without edits of your own", () => {
  expect(newVersion(now, old, false)).toBe("show");
  expect(newVersion(now, old, true)).toBe("keep");
  expect(newVersion(now, null, false)).toBe("show");
});

it("does not put the old text back while the page still has it after a save", () => {
  expect(newVersion(old, now, false)).toBeNull();
  expect(newVersion(now, now, true)).toBeNull();
  expect(newVersion(null, null, true)).toBeNull();
});

it("a save closes the JSON box, but never with something in it that was typed meanwhile", () => {
  expect(jsonAfterSave("{}", "{}")).toBeNull();
  expect(jsonAfterSave('{"name":"Budi"}', "{}")).toBe('{"name":"Budi"}');
});
