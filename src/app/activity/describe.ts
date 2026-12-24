import { sourceLabel } from "@/lib/config";
import { failureReason, taskFailed } from "@/lib/task-failure";
import type { TaskRow, TaskType } from "@/lib/types";

/** Turns a background task's raw payload and result into the short lines Aktivitas shows. */

type Obj = Record<string, unknown>;
const num = (n: number) => n.toLocaleString("id-ID");
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

function parse(json: string | null | undefined): Obj | null {
  if (!json) return null;
  try {
    return obj(JSON.parse(json));
  } catch {
    return null;
  }
}

const NAME: Record<TaskType, string> = {
  pipeline: "Cari, nilai, dan bikin CV",
  scrape: "Cari loker",
  score: "Nilai loker baru",
  tailor: "Bikin CV",
  render_cv: "Bikin PDF",
  prep: "Bahan interview",
  parse_cv: "Baca CV lo",
  message: "Tulis pesan",
  outreach: "Siapin sapaan",
  hunt: "Cari loker",
  hunt_source: "Cari di satu situs",
  refilter: "Cek ulang loker",
  enrich: "Lengkapi isi loker",
  signin: "Login ke situs",
};

/** Source nodes of a search, where the node name is not the site's name. */
const NODE: Record<string, string> = { linkedin_guest: "LinkedIn", linkedin_login: "LinkedIn", threads_login: "Threads", remote: "situs remote", web: "web", ats: "situs karier", boards: "Dealls, Tech in Asia, dan Karirhub", gigs: "postingan" };

/** The job a task is about, if it is about one. */
export const taskJobId = (t: Pick<TaskRow, "payload">): number | null => count(parse(t.payload)?.jobId);

/** "Nilai 72 loker", "Bahan interview Acme", "Cari di Kalibrr". */
export function taskName(t: Pick<TaskRow, "type" | "payload">, company?: string | null): string {
  const p = parse(t.payload) ?? {};
  if (t.type === "score" && Array.isArray(p.jobIds)) return `Nilai ${num(p.jobIds.length)} loker`;
  if (t.type === "hunt_source" && text(p.node)) return `Cari di ${NODE[text(p.node)] ?? sourceLabel(text(p.node))}`;
  if (t.type === "signin" && text(p.site)) return `Login ke ${sourceLabel(text(p.site))}`;
  if (t.type === "pipeline" && p.scheduled) return "Pencarian terjadwal";
  const name = NAME[t.type] ?? "Tugas lain";
  return company && taskJobId(t) != null ? `${name} ${company}` : name;
}

export type TaskState = "queued" | "running" | "done" | "partial" | "failed" | "cancelled";

/** The stored status, corrected for runs that "finished" while some or all of their items failed. */
export function taskState(t: Pick<TaskRow, "status" | "result">): TaskState {
  if (t.status !== "done") return t.status;
  if (taskFailed(t)) return "failed";
  const r = parse(t.result);
  const inner = obj(r?.result) ?? r;
  // The scheduled search keeps the numbers of each step apart.
  const failed = [inner?.failed, inner?.errors, inner?.tailorFailed, obj(inner?.scored)?.failed, obj(inner?.scraped)?.errors];
  return failed.some((n) => (count(n) ?? 0) > 0) ? "partial" : "done";
}

const newJobs = (n: number) => (n ? `${num(n)} loker baru` : "Nggak ada yang baru");

function scrapeLine(r: Obj): string {
  const n = count(r.inserted);
  if (n == null) return "";
  // `boards` leaves LinkedIn out, so the rest of the count is what LinkedIn gave.
  const boards = Object.values(obj(r.boards) ?? {}).map((b) => count(obj(b)?.inserted) ?? 0);
  const sites = boards.filter((x) => x > 0).length + (n > boards.reduce((a, b) => a + b, 0) ? 1 : 0);
  const errors = count(r.errors) ?? 0;
  return `${newJobs(n)}${n && sites > 1 ? ` dari ${sites} situs` : ""}${errors ? `, ${num(errors)} pencarian gagal` : ""}`;
}

function scoreLine(r: Obj): string {
  const scored = count(r.scored);
  if (scored == null) return "";
  const failed = count(r.failed) ?? 0;
  const good = Array.isArray(r.shortlisted) ? r.shortlisted.length : 0;
  return `${scored ? `${num(scored)} loker dinilai` : failed ? "" : "Nggak ada loker yang perlu dinilai"}${good ? `, ${num(good)} cocok` : ""}${failed ? `${scored ? ", " : ""}${num(failed)} gagal` : ""}`;
}

/** Why a search rated only a part of what it found: the assistant was logged out, or its limit was reached. */
function leftLine(r: Obj): string {
  const left = count(r.untried) ?? 0;
  return left ? `${num(left)} belum dicoba. ${failureReason(text(r.error))}` : "";
}

function resultLine(type: TaskType, r: Obj): string {
  switch (type) {
    case "hunt": {
      const per = Object.values(obj(r.perSource) ?? {}).map((n) => count(n) ?? 0).filter((n) => n > 0);
      if (!obj(r.perSource)) return "";
      const total = per.reduce((a, b) => a + b, 0);
      return `${newJobs(total)}${per.length > 1 ? ` dari ${per.length} situs` : ""}`;
    }
    case "scrape":
    case "hunt_source":
      return scrapeLine(r);
    case "score":
      return scoreLine(r);
    case "pipeline": {
      const cvs = count(r.tailored) ?? 0;
      const scored = obj(r.scored) ?? {};
      const cvFailed = count(r.tailorFailed) ?? 0;
      const why = leftLine(scored) || (cvFailed ? failureReason(text(r.tailorError)) : "");
      const line = [scrapeLine(obj(r.scraped) ?? {}), scoreLine(scored), cvs ? `${num(cvs)} CV jadi` : "", cvFailed ? `${num(cvFailed)} CV gagal dibikin` : ""].filter(Boolean).join(", ");
      return why ? `${line}. ${why}` : line;
    }
    case "refilter": {
      const checked = count(r.checked);
      const skipped = Object.values(obj(r.tally) ?? {}).reduce<number>((a, b) => a + (count(b) ?? 0), 0);
      return checked == null ? "" : `${num(checked)} loker dicek, ${skipped ? `${num(skipped)} dilewati` : "nggak ada yang dilewati"}`;
    }
    case "tailor": return "CV dan surat lamaran jadi";
    case "render_cv": return "PDF jadi";
    case "prep": return "Bahan interview jadi";
    case "parse_cv": return `CV kebaca${count(r.experience) ? `, ${count(r.experience)} pengalaman` : ""}`;
    case "message": return "Pesannya jadi";
    case "outreach": return count(r.options) ? `${count(r.options)} pilihan sapaan` : "Sapaannya jadi";
    case "signin": return "Sudah login";
    default: return "";
  }
}

/** One plain line for how a task that did not fail went. Never raw JSON: anything unknown is just "Selesai". */
export function taskResult(t: Pick<TaskRow, "type" | "status" | "result">): string {
  if (t.status === "queued") return "Nunggu tugas lain selesai";
  if (t.status === "running") return "Lagi dikerjain";
  if (t.status === "cancelled") return "Lo batalin";
  const r = parse(t.result);
  if (!r) return "Selesai";
  // Search tasks wrap what they did as { runId, status, result }.
  const wrapped = "runId" in r;
  if (r.stopped === true || r.status === "stopped") return "Dihentikan di tengah jalan";
  const inner = wrapped ? obj(r.result) : r;
  return (inner && resultLine(t.type, inner)) || "Selesai";
}

/**
 * Tasks that can run again exactly as they were: they only search, rate or write a new draft.
 * Left out: `apply` (opens a real application form), `parse_cv` (would replace the CV you have now),
 * `signin` (its button is in Pengaturan).
 */
const REPEATABLE = new Set<TaskType>(["pipeline", "scrape", "score", "tailor", "render_cv", "prep", "message", "outreach", "hunt", "hunt_source", "refilter", "enrich"]);

/** Whether to offer "Coba lagi". `newer` = tasks started after this one: if the same work ran again since, there is nothing to repeat. */
export function canRetry(t: Pick<TaskRow, "id" | "type" | "status" | "result" | "payload">, newer: Pick<TaskRow, "type" | "payload">[]): boolean {
  return taskState(t) === "failed" && REPEATABLE.has(t.type) && parse(t.payload) != null && !newer.some((n) => n.type === t.type && (n.payload === t.payload || parse(n.payload)?.retryOf === t.id));
}

export const taskPayload = (t: Pick<TaskRow, "payload">): Obj => parse(t.payload) ?? {};
