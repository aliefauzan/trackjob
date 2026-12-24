import { expect, it } from "vitest";
import { hrefFromHash, saveError, sectionOf, settingsTabs } from "./sections";

it("reads the tab from the address, old names included", () => {
  expect(sectionOf("keywords")).toBe("keywords");
  expect(sectionOf("notify")).toBe("notifications");
  expect(sectionOf("tailoring")).toBe("ai");
  expect(sectionOf("toString")).toBeNull();
  expect(sectionOf(undefined)).toBeNull();
  expect(sectionOf(["ai"])).toBeNull();
});

it("keeps old hash links working", () => {
  expect(hrefFromHash("#sources")).toBe("/settings?tab=sources");
  expect(hrefFromHash("#accounts")).toBe("/settings?tab=sources#accounts");
  expect(hrefFromHash("#main-content")).toBeNull();
});

it("has one active tab, Aktivitas included", () => {
  expect(settingsTabs("activity").filter((t) => t.active)).toEqual([{ href: "/activity", label: "Aktivitas", active: true }]);
  expect(settingsTabs("ai").filter((t) => t.active)).toHaveLength(1);
});

it("names the field in a rejected save", () => {
  expect(saveError("search", JSON.stringify([{ path: ["queries", 0, "keywords"], message: "Too small" }]))).toBe("Ada isian pencarian yang belum pas: queries.0.keywords");
  expect(saveError("llm", "API key wajib diisi")).toBe("API key wajib diisi");
  expect(saveError("llm", "")).toBe("Coba lagi sebentar lagi");
});
