import { describe, expect, it } from "vitest";
import { cardProgress, formatDuration, progressText, taskProgress, toastCards } from "./task-progress";

const start = "2026-12-03T05:00:00.000Z";
const at = (sec: number) => Date.parse(start) + sec * 1000;

describe("taskProgress", () => {
  it("estimates time left from the pace so far", () => {
    expect(taskProgress("Scored 20/80", start, at(60))).toEqual({ done: 20, total: 80, percent: 25, elapsedMs: 60_000, etaMs: 180_000 });
  });

  it("has no estimate before the first item is done", () => {
    expect(taskProgress("Scored 0/80", start, at(10))).toMatchObject({ percent: 0, etaMs: null });
  });

  it("uses the last count in the text", () => {
    expect(taskProgress('"Go" in Bali — page 1/3 · Scored 5/10', start, at(50))).toMatchObject({ done: 5, total: 10 });
  });

  it("shows only elapsed time when there is no count", () => {
    expect(taskProgress("JobStreet (browser) — \"Go\"", start, at(30))).toEqual({ done: null, total: null, percent: null, elapsedMs: 30_000, etaMs: null });
    expect(taskProgress(null, null, at(30)).elapsedMs).toBe(0);
  });
});

describe("formatDuration", () => {
  it("formats seconds, minutes and hours", () => {
    expect(formatDuration(45_000)).toBe("45s");
    expect(formatDuration(75_000)).toBe("1m 15s");
    expect(formatDuration(3_900_000)).toBe("1h 5m");
  });
});

describe("toastCards", () => {
  it("shows two cards at most, running tasks first, and counts the rest", () => {
    const tasks = [1, 2, 3, 4, 5].map((id) => ({ id, status: id === 4 ? "running" : "queued" }));
    expect(toastCards(tasks)).toEqual({ shown: [tasks[3], tasks[0]], more: 3 });
    expect(toastCards(tasks.slice(0, 1))).toEqual({ shown: [tasks[0]], more: 0 });
    expect(toastCards([])).toEqual({ shown: [], more: 0 });
  });
});

it("says what a task does in plain Indonesian, and keeps terminal lines out", () => {
  expect(progressText("Structuring your CV with AI…")).toBe("AI lagi nyusun isi CV lo");
  expect(progressText("Researching Contoh and building your prep pack (takes a few minutes)…")).toMatch(/riset/);
  expect(progressText("Remote board failed — HTTP 500")).toBeNull();
  expect(progressText(null)).toBeNull();
});

describe("cardProgress", () => {
  it("has a bar and a finish time only when the count is the whole task", () => {
    const card = (type: string, progress: string) => cardProgress({ type, progress, started_at: start }, at(60)).percent;
    expect(card("score", "Scored 20/80")).toBe(25);
    expect(card("tailor", "Coverage 5/7, 2 issue(s). Fixing (1/3)…")).toBeNull();
    expect(card("pipeline", '"Go" in Bali — page 2/3')).toBeNull();
  });

  it("says what the AI does while it fixes a CV, also in the scheduled search", () => {
    expect(progressText("Coverage 5/7, 2 issue(s). Fixing (1/3)…")).toMatch(/benerin CV/);
    expect(progressText("Scored 3/9 · 1 failed")).toBe("AI lagi nilai loker, 3 dari 9, 1 gagal");
    expect(progressText("[Acme [ID]] Rendering PDFs…")).toBe("Acme [ID]: Lagi bikin PDF-nya");
  });
});
