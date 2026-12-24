import fs from "node:fs";
import { applyRefusal, isApplyLost, isOpen, jobNumber, latestApplyRuns, listMail, reportApply, saveMail } from "../lib/apply-runs";
import { readReport, refuseSecret } from "../lib/apply-report";
import { webUrl } from "../lib/chrome-tab";
import { cvDocsConfigSchema, DOCS_TAB_LIMIT } from "../lib/config";
import { docHome, docLink, parseDocHome } from "../lib/cv/doc-home";
import * as repo from "../lib/repo";
import { getConfig, getProfile, setConfig } from "../lib/settings";
import { changeStage } from "../lib/stage-hooks";
import type { ApplyRun, MailItem } from "../lib/types";

/** The `tj` commands an assistant uses while it prepares an application: apply, tailor, mail, docs. */

export type Ctx = { ownerId: string; pos: string[]; opt: Record<string, string>; json: boolean };

function readJson(file: string): unknown {
  const raw = fs.readFileSync(file, "utf8");
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${file} is not valid JSON`);
  }
}

async function jobOf(pos: string[], usage: string) {
  const id = jobNumber(pos[0]);
  if (!id) throw new Error(usage);
  const job = await repo.getJob(id);
  if (!job) throw new Error(`No job #${id}`);
  return job;
}

function printRun(run: ApplyRun) {
  console.log(`Run        ${run.status}${isApplyLost(run) ? " (no report for 30 minutes)" : ""}, step ${run.step}, ${run.assistant}, last report ${new Date(run.last_report_at).toLocaleString("sv-SE").slice(0, 16)}`);
  if (run.needs) console.log(`Needs      ${run.needs}`);
  if (run.form_url) console.log(`Form       ${run.form_url}`);
  for (const a of run.answers) console.log(`  ${a.question}: ${a.answer}`);
  for (const b of run.blanks) console.log(`  (empty) ${b.question}: ${b.reason}`);
}

const REPORT_OPTIONS = ["assistant", "step", "status", "needs", "form-url", "answers", "blanks"];

export async function apply({ pos, opt, json }: Ctx) {
  const job = await jobOf(pos, "Usage: tj apply <id> [--assistant <claude|codex|antigravity>] [--step read|cv|form|audit|send] [--status working|needs_you|ready|stopped|failed] [--needs <text>] [--form-url <url>] [--answers <file.json>] [--blanks <file.json>]");
  // A misspelled option must not look like a report that worked.
  const unknown = Object.keys(opt).find((o) => o !== "json" && !REPORT_OPTIONS.includes(o));
  if (unknown) throw new Error(`Unknown option --${unknown}. Options: ${REPORT_OPTIONS.map((o) => `--${o}`).join(", ")}`);
  const latest = (await latestApplyRuns([job.id])).get(job.id);

  if (!REPORT_OPTIONS.some((o) => opt[o] !== undefined)) {
    const pdfs = await repo.latestPdfs([job.id]);
    if (json) return console.log(JSON.stringify({ job: { id: job.id, stage: job.stage, cv_doc_url: job.cv_doc_url, cv_doc_label: job.cv_doc_label }, run: latest ?? null, pdfs }));
    console.log(`Job        #${job.id} ${job.title} — ${job.company} (${job.stage})`);
    if (job.cv_doc_url) console.log(`CV         ${job.cv_doc_label ?? "CV"} ${job.cv_doc_url}`);
    for (const p of pdfs) console.log(`${p.kind === "cv" ? "CV PDF    " : "Letter PDF"} ${p.pdf_path}`);
    const made = await Promise.all((["cv", "cover_letter"] as const).map((kind) => repo.latestDocument(job.id, kind)));
    // Edited a moment ago, or its task failed. Without this line it reads as "there is no CV".
    for (const d of made) if (d && !d.pdf_path) console.log(`${d.kind === "cv" ? "CV PDF    " : "Letter PDF"} not ready: the PDF is still being made, or press "Bikin PDF" on the job page`);
    return latest ? printRun(latest) : console.log("Run        none");
  }

  const open = latest && isOpen(latest.status) ? latest : undefined;
  // Before the options are read, so a stopped session is told to stop and not how to start.
  const refusal = applyRefusal(job, latest, opt);
  if (refusal) throw new Error(refusal);
  const report = readReport(opt, open, readJson);
  if (!open && report.status === "stopped") throw new Error(`Job #${job.id} has no open run to stop.`);

  const run = await reportApply(job.id, report);
  if (isOpen(run.status) && ["new", "shortlisted"].includes(job.stage)) await changeStage(job.id, "ready", "Mulai disiapin asisten");
  if (run.status === "ready" && open?.status !== "ready") await repo.addEvent(job.id, "system", "Form sudah diisi asisten, tinggal dikirim");
  if (json) return console.log(JSON.stringify(run));
  if (open && open.step !== "read" && report.step === "read") console.log(`Note: ${open.assistant} already had a run on this job (step ${open.step}, last report ${new Date(open.last_report_at).toLocaleString("sv-SE").slice(0, 16)}). If another session is still working on it, stop and ask the user.`);
  console.log(`#${job.id} ${run.step}, ${run.status}${run.needs ? `: ${run.needs}` : ""}`);
}

/** Queue TrackJob's own CV and cover letter for a job. The worker of the running app makes them. */
export async function tailor({ pos, json }: Ctx) {
  const job = await jobOf(pos, "Usage: tj tailor <id>");
  if (!(await getProfile()).cv) throw new Error("No master CV yet. The user adds it on the Profile page first.");
  const running = (await repo.activeTasksForJob(job.id)).find((t) => t.type === "tailor");
  const taskId = running?.id ?? (await repo.enqueueTask("tailor", { jobId: job.id }));
  if (json) return console.log(JSON.stringify({ taskId, already: !!running }));
  console.log(`${running ? "Already being made" : "Queued"} (task ${taskId}). TrackJob must be running. The PDF path shows in: pnpm tj apply ${job.id}`);
}

const one = (s: string) => s.replace(/\s+/g, " ").trim();

/** Options of `tj mail add` as a row. Only a one-line summary is kept, never the mail text. */
export function readMail(opt: Record<string, string>, toIso: (v: string) => string, now: Date = new Date()): Omit<MailItem, "id" | "done"> {
  const usage = 'Usage: tj mail add --company <c> --summary "<one line>" --url <link to the mail> --kind reply|draft [--job <id>] [--needs-reply] [--date 2026-12-24]';
  if (!opt.company?.trim() || !opt.summary?.trim() || !opt.url || !opt.kind) throw new Error(usage);
  if (opt.kind !== "reply" && opt.kind !== "draft") throw new Error("--kind must be reply (a mail that came in) or draft (a mail the user can send)");
  if (!webUrl(opt.url)) throw new Error("--url must be an http(s) address");
  const summary = one(opt.summary);
  if (summary.length > 200) throw new Error("--summary is one line of at most 200 characters. Do not paste the mail.");
  refuseSecret("--summary", summary);
  const job = opt.job === undefined ? null : jobNumber(opt.job);
  if (opt.job !== undefined && !job) throw new Error("--job must be a job number");
  return { job_id: job, kind: opt.kind, company: one(opt.company).slice(0, 120), summary, url: opt.url, needs_reply: opt["needs-reply"] === "true", mailed_at: opt.date ? toIso(opt.date) : now.toISOString() };
}

export async function mail({ pos, opt, json }: Ctx, toIso: (v: string) => string) {
  if (pos[0] === "add") {
    const item = readMail(opt, toIso);
    if (item.job_id !== null && !(await repo.getJob(item.job_id))) throw new Error(`No job #${item.job_id}`);
    const saved = await saveMail(item);
    return console.log(json ? JSON.stringify(saved) : `Mail #${saved.id} saved: ${saved.company}, ${saved.summary}`);
  }
  if (pos[0] && pos[0] !== "list") throw new Error("Usage: tj mail list | tj mail add …");
  const items = await listMail();
  if (json) return console.log(JSON.stringify(items));
  for (const m of items) console.log(`${new Date(m.mailed_at).toLocaleDateString("sv-SE")}  ${m.done ? "done " : "     "}${m.kind.padEnd(5)} ${m.company}: ${m.summary}${m.needs_reply ? "  [needs a reply]" : ""}${m.job_id ? `  #${m.job_id}` : ""}`);
  console.log(`${items.length} mails.`);
}

export async function docs({ pos, json }: Ctx) {
  if (pos[0] === "set") {
    if (!pos[1]) throw new Error('Usage: tj docs set <file.json>  {"tabs": 42, "groups": [{"name": "Backend", "cvs": ["CV - Acme"]}], "waiting": []}');
    const parsed = cvDocsConfigSchema.omit({ reportedAt: true }).required({ tabs: true }).safeParse(readJson(pos[1]));
    if (!parsed.success) throw new Error(`Not the expected shape: ${parsed.error.issues.map((i) => `${i.path.join(".") || "file"}: ${i.message}`).join("; ")}`);
    await setConfig("cv_docs", { ...parsed.data, reportedAt: new Date().toISOString() });
    return console.log(`Saved: ${parsed.data.tabs} of ${DOCS_TAB_LIMIT} tabs, ${parsed.data.groups.length} parent tabs, ${parsed.data.waiting.length} CVs waiting for space.`);
  }
  if (pos[0] === "link") {
    const home = parseDocHome(pos[1] ?? "");
    if (!home) throw new Error("Usage: tj docs link <Google Docs link, copied with the tab of the full CV open>");
    await setConfig("tailoring", { ...(await getConfig("tailoring")), cvHome: "docs", cvDocUrl: docLink(home) });
    return console.log(`CVs go to ${home.url}${home.tab ? `, full CV in tab ${home.tab}` : ". The link names no tab: the first tab is the full CV"}.`);
  }
  if (pos[0]) throw new Error("Usage: tj docs | tj docs link <link> | tj docs set <file.json>");
  const [cfg, { cvHome, cvDocUrl }] = await Promise.all([getConfig("cv_docs"), getConfig("tailoring")]);
  const home = docHome(cvDocUrl);
  const doc = home?.url ?? null;
  const master = home?.tab || null;
  if (json) return console.log(JSON.stringify({ cvHome, doc, master, ...cfg }));
  console.log(`CVs are kept in  ${cvHome === "docs" ? "Google Docs" : "PDF made by TrackJob"}`);
  console.log(`CV Google Doc    ${doc ?? "not set. Ask the user for the link, then: pnpm tj docs link <link>"}`);
  if (master) console.log(`Master tab       ${master}`);
  console.log(`Tabs             ${cfg.reportedAt ? `${cfg.tabs} of ${DOCS_TAB_LIMIT}, reported ${new Date(cfg.reportedAt).toLocaleDateString("sv-SE")}` : "not reported yet"}`);
  for (const g of cfg.groups) console.log(`  ${g.name} (${g.cvs.length})${g.cvs.length ? `: ${g.cvs.join(", ")}` : ""}`);
  if (cfg.waiting.length) console.log(`Waiting for space: ${cfg.waiting.join(", ")}`);
}
