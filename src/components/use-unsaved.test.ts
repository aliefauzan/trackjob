import { beforeEach, expect, it, vi } from "vitest";
import { leavesTo, mayLeave } from "./use-unsaved";

const link = (href: string, extra: { target?: string; download?: boolean } = {}) => {
  const u = new URL(href, "http://127.0.0.1:3000/jobs/7?tab=documents");
  return { origin: u.origin, pathname: u.pathname, search: u.search, hash: u.hash, target: extra.target ?? "", hasAttribute: () => !!extra.download };
};
const click = (a: ReturnType<typeof link> | null, extra: object = {}) =>
  ({ defaultPrevented: false, button: 0, target: { closest: () => a }, ...extra }) as unknown as MouseEvent;

beforeEach(() => {
  vi.stubGlobal("location", { origin: "http://127.0.0.1:3000", pathname: "/jobs/7", search: "?tab=documents" });
});

it("another tab of the job or a menu link takes the page away, and what was typed in it", () => {
  expect(leavesTo(click(link("/jobs/7?tab=people")))).toBe("/jobs/7?tab=people");
  expect(leavesTo(click(link("/jobs")))).toBe("/jobs");
});

it("asks nothing when the page stays", () => {
  expect(leavesTo(click(null))).toBeNull();
  expect(leavesTo(click(link("#surat")))).toBeNull();
  expect(leavesTo(click(link("/api/files?name=cv.pdf&download")))).toBeNull();
  expect(leavesTo(click(link("/jobs", { target: "_blank" })))).toBeNull();
  expect(leavesTo(click(link("https://docs.google.com/document/d/x")))).toBeNull();
  expect(leavesTo(click(link("/jobs"), { metaKey: true }))).toBeNull();
});

it("asks once per click, also with unsaved text in two editors", () => {
  const confirm = vi.fn(() => true);
  vi.stubGlobal("window", { confirm });
  const leave = click(link("/jobs"));
  expect([mayLeave(leave), mayLeave(leave)]).toEqual([true, true]);
  expect(confirm).toHaveBeenCalledTimes(1);
  confirm.mockReturnValue(false);
  expect(mayLeave(click(link("/jobs")))).toBe(false);
  expect(confirm).toHaveBeenCalledTimes(2);
});
