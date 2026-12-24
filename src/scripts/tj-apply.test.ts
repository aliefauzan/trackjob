import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplyRun, JobRow } from "../lib/types";

const m = vi.hoisted(() => ({
  job: null as Partial<JobRow> | null,
  latest: undefined as Partial<ApplyRun> | undefined,
  reportApply: vi.fn(),
  changeStage: vi.fn(async () => undefined),
  addEvent: vi.fn(async () => {}),
}));
vi.mock("../lib/auth", () => ({ currentOwnerId: async () => "o" }));
vi.mock("../lib/db", () => ({ getDb: () => vi.fn(), CV_DIR: "/tmp" }));
vi.mock("../lib/stage-hooks", () => ({ changeStage: m.changeStage }));
vi.mock("../lib/settings", () => ({ getConfig: vi.fn(), getProfile: vi.fn(), setConfig: vi.fn() }));
vi.mock("../lib/repo", () => ({ getJob: async () => m.job, addEvent: m.addEvent, latestPdfs: async () => [], latestDocument: async () => undefined }));
vi.mock("../lib/apply-runs", async () => ({
  ...(await vi.importActual<object>("../lib/apply-runs")),
  latestApplyRuns: async () => new Map(m.latest ? [[7, m.latest]] : []),
  reportApply: m.reportApply,
}));

const { apply, readMail } = await import("./tj-apply");
const call = (opt: Record<string, string>) => apply({ ownerId: "o", pos: ["7"], opt, json: false });

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "log").mockImplementation(() => {});
  m.job = { id: 7, stage: "shortlisted", title: "Dev", company: "Acme" };
  m.latest = undefined;
  m.reportApply.mockImplementation(async (_id: number, r: Partial<ApplyRun>) => ({ needs: null, ...r, step: r.step ?? "read", status: r.status ?? "working" }));
});

describe("tj apply", () => {
  it("starting a run moves the job to Siap dikirim", async () => {
    await call({ assistant: "claude" });
    expect(m.reportApply).toHaveBeenCalledWith(7, expect.objectContaining({ assistant: "claude" }));
    expect(m.changeStage).toHaveBeenCalledWith(7, "ready", expect.any(String));
  });
  it("a job that cannot be prepared stays where it is", async () => {
    await call({ assistant: "claude", status: "failed", needs: "Posting closed" });
    expect(m.reportApply).toHaveBeenCalled();
    expect(m.changeStage).not.toHaveBeenCalled();
  });
  it("without options it only reads", async () => {
    await call({});
    expect(m.reportApply).not.toHaveBeenCalled();
    expect(m.changeStage).not.toHaveBeenCalled();
  });
  it("saves nothing when the user stopped the run or the job is already sent", async () => {
    m.job!.stage = "ready";
    m.latest = { status: "stopped", assistant: "claude" };
    await expect(call({ assistant: "claude", step: "form" })).rejects.toThrow("was stopped");
    m.job!.stage = "applied";
    await expect(call({ assistant: "claude" })).rejects.toThrow("already at");
    expect(m.reportApply).not.toHaveBeenCalled();
  });
  it("tells a stopped session to stop, not how to start", async () => {
    m.job!.stage = "ready";
    m.latest = { status: "stopped", assistant: "claude" };
    await expect(call({ status: "needs_you", needs: "Login" })).rejects.toThrow("was stopped");
    expect(m.reportApply).not.toHaveBeenCalled();
  });
  it("refuses a misspelled option", async () => {
    await expect(call({ assistant: "claude", stauts: "ready" })).rejects.toThrow("Unknown option --stauts");
    expect(m.reportApply).not.toHaveBeenCalled();
  });
  it("puts one line on the timeline when the form is filled in", async () => {
    m.job!.stage = "ready";
    m.latest = { status: "working", assistant: "claude" };
    m.reportApply.mockResolvedValue({ step: "send", status: "ready", needs: null });
    await call({ status: "ready" });
    expect(m.addEvent).toHaveBeenCalledTimes(1);
    m.latest = { status: "ready", assistant: "claude" };
    await call({ status: "ready" });
    expect(m.addEvent).toHaveBeenCalledTimes(1);
  });
});

describe("tj mail add", () => {
  const ok = { company: "Acme", summary: "Undangan\n interview", url: "https://mail.example.com/1", kind: "reply" };
  const iso = (v: string) => new Date(v).toISOString();
  it("keeps one line and the link", () => {
    expect(readMail({ ...ok, job: "7", "needs-reply": "true", date: "2026-12-20" }, iso)).toEqual({ job_id: 7, kind: "reply", company: "Acme", summary: "Undangan interview", url: ok.url, needs_reply: true, mailed_at: "2026-12-20T00:00:00.000Z" });
  });
  it("refuses a pasted mail, a bad link and a wrong kind", () => {
    expect(() => readMail({ ...ok, summary: "x".repeat(201) }, iso)).toThrow("200");
    expect(() => readMail({ ...ok, url: "javascript:1" }, iso)).toThrow("http");
    expect(() => readMail({ ...ok, kind: "spam" }, iso)).toThrow("--kind");
    expect(() => readMail({ company: "Acme" }, iso)).toThrow("Usage");
  });
});
