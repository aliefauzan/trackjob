import { describe, expect, it } from "vitest";
import type { TaskRow } from "@/lib/types";
import { canRetry, taskName, taskResult, taskState } from "./describe";

const task = (type: TaskRow["type"], result: unknown = null, payload: unknown = {}, status: TaskRow["status"] = "done") =>
  ({ id: 1, type, status, payload: JSON.stringify(payload), result: result == null ? null : typeof result === "string" ? result : JSON.stringify(result) });

describe("taskName", () => {
  it.each([
    [task("score", null, { jobIds: [1, 2, 3] }), undefined, "Nilai 3 loker"],
    [task("score"), undefined, "Nilai loker baru"],
    [task("prep", null, { jobId: 7, stage: "interview_hr" }), "Acme", "Bahan interview Acme"],
    [task("prep", null, { jobId: 7 }), null, "Bahan interview"],
    [task("hunt_source", null, { node: "kalibrr" }), undefined, "Cari di Kalibrr"],
    [task("hunt_source", null, { node: "linkedin_guest" }), undefined, "Cari di LinkedIn"],
    [task("signin", null, { site: "threads" }), undefined, "Login ke Threads"],
    [task("pipeline", null, { scheduled: true }), undefined, "Pencarian terjadwal"],
    [{ ...task("tailor"), payload: "broken{" }, "Acme", "Bikin CV"],
    [task("brand_new" as TaskRow["type"]), undefined, "Tugas lain"],
  ] as const)("names %#", (t, company, name) => expect(taskName(t, company)).toBe(name));
});

describe("taskResult", () => {
  it.each([
    ["hunt", { status: "done", perSource: { glints: 15, linkedin: 3, remoteok: 0 }, best: [] }, "18 loker baru dari 2 situs"],
    ["hunt", { status: "done", perSource: {} }, "Nggak ada yang baru"],
    ["hunt", { status: "stopped", perSource: { glints: 15 } }, "Dihentikan di tengah jalan"],
    ["hunt_source", { runId: 6, status: "done", result: { inserted: 0, errors: 0, boards: {} } }, "Nggak ada yang baru"],
    ["hunt_source", { runId: 6, status: "stopped", result: null }, "Dihentikan di tengah jalan"],
    ["scrape", { stopped: true, runId: 3 }, "Dihentikan di tengah jalan"],
    ["scrape", { inserted: 235, errors: 0, boards: { kalibrr: { inserted: 6 }, glints: { inserted: 123 }, remotive: { inserted: 0 } } }, "235 loker baru dari 3 situs"],
    ["scrape", { inserted: 1, errors: 2, boards: { glints: { inserted: 1 } } }, "1 loker baru, 2 pencarian gagal"],
    ["score", { scored: 1200, failed: 0 }, "1.200 loker dinilai"],
    ["score", { scored: 70, failed: 2, shortlisted: [4, 5] }, "70 loker dinilai, 2 cocok, 2 gagal"],
    ["score", { runId: 9, status: "done", result: { scored: 0, failed: 0 } }, "Nggak ada loker yang perlu dinilai"],
    ["pipeline", { expired: 0, scraped: { inserted: 4, errors: 0 }, scored: { scored: 4, failed: 0 }, tailored: 1 }, "4 loker baru, 4 loker dinilai, 1 CV jadi"],
    ["pipeline", { scraped: { inserted: 9, errors: 0 }, scored: { scored: 4, failed: 1, untried: 4, error: "Claude error: Not logged in" }, tailored: 0 }, "9 loker baru, 4 loker dinilai, 1 gagal. 4 belum dicoba. Claude belum login. Jalanin `claude auth login` di terminal, lalu coba lagi."],
    ["pipeline", { scraped: { inserted: 4, errors: 0 }, scored: { scored: 4, failed: 0 }, tailored: 1, tailorFailed: 1, tailorError: "Claude CLI timed out after 360s" }, "4 loker baru, 4 loker dinilai, 1 CV jadi, 1 CV gagal dibikin. Kelamaan nggak ada jawaban, jadi dihentikan."],
    ["refilter", { runId: 1, status: "done", result: { checked: 40, tally: { "too old": 3, closed: 1 }, unchanged: 36 } }, "40 loker dicek, 4 dilewati"],
    ["enrich", { runId: 1, status: "done" }, "Selesai"],
    ["tailor", { cvDocId: 1, clDocId: 2 }, "CV dan surat lamaran jadi"],
    ["parse_cv", { name: "Someone", experience: 3 }, "CV kebaca, 3 pengalaman"],
    ["outreach", { contactId: 1, step: "x", options: 3 }, "3 pilihan sapaan"],
  ] as const)("%s %j", (type, result, line) => expect(taskResult(task(type, result))).toBe(line));

  it("never prints raw JSON for something it does not know", () => {
    for (const raw of ['{"weird":{"deep":[1]}}', "[1,2]", '"text"', "12", "null", "broken{", '{"scored":"many"}', '{"perSource":null}'])
      for (const type of ["hunt", "score", "scrape", "refilter", "pipeline", "brand_new"] as TaskRow["type"][]) expect(taskResult(task(type, raw))).toBe("Selesai");
  });
  it("says what an unfinished task is doing", () => {
    expect(taskResult(task("score", null, {}, "queued"))).toBe("Nunggu tugas lain selesai");
    expect(taskResult(task("score", null, {}, "cancelled"))).toBe("Lo batalin");
  });
});

describe("taskState", () => {
  it("tells all failed, some failed and fine apart", () => {
    expect(taskState(task("score", { scored: 0, failed: 79 }))).toBe("failed");
    expect(taskState(task("score", { scored: 5, failed: 1 }))).toBe("partial");
    expect(taskState(task("hunt_source", { runId: 1, result: { inserted: 1, errors: 3 } }))).toBe("partial");
    expect(taskState(task("score", { scored: 5, failed: 0 }))).toBe("done");
    expect(taskState(task("pipeline", { scraped: { errors: 0 }, scored: { scored: 4, failed: 3, untried: 5 }, tailored: 0 }))).toBe("partial");
    expect(taskState(task("prep", null, {}, "running"))).toBe("running");
  });
});

describe("canRetry", () => {
  const failed = task("score", null, { jobIds: [1, 2] }, "failed");
  it("offers failed work that nobody repeated yet", () => {
    expect(canRetry(failed, [])).toBe(true);
    expect(canRetry(failed, [task("score", null, { jobIds: [9] })])).toBe(true);
    expect(canRetry(task("score", { scored: 0, failed: 2 }, { jobIds: [1, 2] }), [])).toBe(true);
  });
  it("does not when the same work ran again, or it did not fail", () => {
    expect(canRetry(failed, [task("score", { scored: 2, failed: 0 }, { jobIds: [1, 2] })])).toBe(false);
    expect(canRetry(task("score", { scored: 2, failed: 0 }), [])).toBe(false);
  });
  it("never repeats an application form, a CV import or a sign-in", () => {
    for (const type of ["parse_cv", "signin"] as const) expect(canRetry(task(type, null, { jobId: 1 }, "failed"), [])).toBe(false);
  });
  it("leaves a task with an unreadable payload alone", () => {
    expect(canRetry({ ...failed, payload: "broken{" }, [])).toBe(false);
  });
});
