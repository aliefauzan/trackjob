import { describe, expect, it, vi } from "vitest";
import { FOCUS_TAB, focusChromeTab, LIST_TABS, matchTab, parseTabs } from "./chrome-tab";

const tabs = (...urls: string[]) => urls.map((url, i) => ({ id: String(i + 1), url }));
const hit = (target: string, ...urls: string[]) => matchTab(target, tabs(...urls))?.id ?? null;

describe("matchTab", () => {
  it("matches host and path, whatever happened to www, the slash or the tracking", () => {
    expect(hit("https://jobs.example.com/apply/12?utm_source=x", "https://example.com/", "https://www.jobs.example.com/apply/12/?step=2")).toBe("2");
    expect(hit("https://jobs.example.com/apply/12", "https://jobs.example.com/apply/13", "https://jobs.example.com/apply")).toBeNull();
    expect(hit("https://jobs.example.com/apply/12", "https://evil.example/jobs.example.com/apply/12")).toBeNull();
  });
  it("never picks the form of another job on the same page", () => {
    expect(hit("https://example.com/careers?gh_jid=1", "https://example.com/careers?gh_jid=2")).toBeNull();
    expect(hit("https://example.com/careers?gh_jid=1", "https://example.com/careers?gh_jid=2", "https://example.com/careers?gh_jid=1&s=9")).toBe("2");
  });
  it("prefers the tab that shares the most of the query", () => {
    expect(hit("https://example.com/form?lang=id&x=1", "https://example.com/form", "https://example.com/form?lang=id")).toBe("2");
  });
  it("reads a #/ route as part of the path", () => {
    expect(hit("https://example.com/#/apply/1", "https://example.com/#/apply/2", "https://example.com/#/apply/1/")).toBe("2");
  });
  it("only web links", () => {
    expect(hit("javascript:alert(1)", "javascript:alert(1)")).toBeNull();
    expect(hit("https://example.com/a", "chrome://settings", "not a url")).toBeNull();
  });
});

describe("focusChromeTab", () => {
  const list = "11\thttps://example.com/a\n12\thttps://example.com/form?x=1\n";
  it("focuses the matching tab by id, with fixed scripts", async () => {
    const run = vi.fn(async (script: string) => (script === LIST_TABS ? list : "ok\n"));
    expect(await focusChromeTab("https://example.com/form", run, "darwin")).toEqual({ ok: true });
    expect(run.mock.calls).toEqual([[LIST_TABS, []], [FOCUS_TAB, ["12"]]]);
  });
  it("never runs a script for a bad link or another system", async () => {
    const run = vi.fn(async () => "");
    expect(await focusChromeTab("file:///etc/passwd", run, "darwin")).toMatchObject({ reason: "invalid" });
    expect(await focusChromeTab("https://example.com", run, "linux")).toMatchObject({ reason: "unsupported" });
    expect(run).not.toHaveBeenCalled();
  });
  it("says why it did not work", async () => {
    expect(await focusChromeTab("https://example.com/gone", async () => list, "darwin")).toMatchObject({ reason: "closed", message: "Tab-nya sudah ketutup." });
    const deny = async () => { throw new Error("execution error: Not authorized to send Apple events to Google Chrome. (-1743)"); };
    expect(await focusChromeTab("https://example.com/a", deny, "darwin")).toMatchObject({ reason: "permission" });
    expect(await focusChromeTab("https://example.com/a", async () => { throw new Error("timeout"); }, "darwin")).toMatchObject({ reason: "failed" });
  });
  it("parses the list", () => {
    expect(parseTabs(`${list}\n`)).toHaveLength(2);
  });
});
