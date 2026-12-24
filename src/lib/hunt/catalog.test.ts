import { describe, expect, it } from "vitest";
import { searchConfigSchema } from "@/lib/config";
import { graphNodes } from "./catalog";

const cfg = (extra: Record<string, unknown> = {}) => searchConfigSchema.parse(extra);
const find = (nodes: ReturnType<typeof graphNodes>, id: string) => nodes.find((n) => n.id === id);

describe("graphNodes", () => {
  it("drops firecrawl when off", () => {
    expect(find(graphNodes(cfg(), "hunt"), "firecrawl")).toBeUndefined();
  });

  it("firecrawl on: paid, not runnable", () => {
    const n = find(graphNodes(cfg({ extraSources: { firecrawl: { glints: true } } }), "hunt"), "firecrawl");
    expect(n).toMatchObject({ on: true, paid: true, runnable: false });
  });

  it("login nodes have no Run button", () => {
    const nodes = graphNodes(cfg(), "hunt");
    expect(find(nodes, "linkedin_login")?.runnable).toBe(false);
    expect(find(nodes, "threads_login")?.runnable).toBe(false);
  });

  it("threads off in Settings: on for a hunt, off for a scrape", () => {
    expect(find(graphNodes(cfg(), "hunt"), "threads")).toMatchObject({ on: true, onNote: "on for hunts", runnable: true });
    expect(find(graphNodes(cfg(), "scrape"), "threads")).toMatchObject({ on: false, runnable: false });
  });

  it("threads runs on its own: on for source runs and idle graph, strict for scrape and pipeline", () => {
    expect(find(graphNodes(cfg(), "source"), "threads")).toMatchObject({ on: true, onNote: "on for hunts", runnable: true });
    expect(find(graphNodes(cfg(), null), "threads")).toMatchObject({ on: true, onNote: "on for hunts" });
    expect(find(graphNodes(cfg(), "pipeline"), "threads")).toMatchObject({ on: false, runnable: false });
  });

  it("glints from Firecrawl only is not runnable (--only glints turns Firecrawl off)", () => {
    const nodes = graphNodes(cfg({ extraSources: { glintsBrowser: false, firecrawl: { glints: true } } }), "hunt");
    expect(find(nodes, "glints")).toMatchObject({ on: false, runnable: false });
    expect(find(nodes, "firecrawl")).toMatchObject({ on: true, paid: true });
    expect(find(graphNodes(cfg({ extraSources: { glintsBrowser: true } }), "hunt"), "glints")).toMatchObject({ on: true, runnable: true });
  });

  it("off sources are not runnable", () => {
    expect(find(graphNodes(cfg(), "hunt"), "kalibrr")).toMatchObject({ on: false, runnable: false });
  });

  it("expire and tailor_notify only on pipeline", () => {
    const ids = (k: "hunt" | "pipeline") => graphNodes(cfg(), k).map((n) => n.id);
    expect(ids("hunt")).not.toContain("expire");
    expect(ids("hunt")).not.toContain("tailor_notify");
    expect(ids("pipeline")).toEqual(expect.arrayContaining(["expire", "tailor_notify"]));
  });

  it("columns", () => {
    const nodes = graphNodes(cfg(), "pipeline");
    expect(find(nodes, "start")?.column).toBe(0);
    expect(find(nodes, "expire")?.column).toBe(0);
    expect(find(nodes, "remote")?.column).toBe(1);
    expect(find(nodes, "shortlist")?.column).toBe(5);
    expect(find(nodes, "tailor_notify")?.column).toBe(5);
  });
});
