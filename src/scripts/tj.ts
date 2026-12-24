/**
 * TrackJob from the terminal: the everyday lookups and updates, without opening
 * the app or writing SQL.
 *
 *   pnpm tj find <text>                 jobs whose company, title or URL contains the text
 *   pnpm tj show <id>                   one job in full (stage, dates, CV sent, notes, contact)
 *   pnpm tj stage <id…> <stage>         move jobs to a stage (applied, rejected, skipped, interview_hr…)
 *        --note "text"                  message on the timeline
 *        --date 2026-12-14              when you applied (default: now)
 *        --cv <url|tabId> [--cv-label]  the CV that was sent (a Google Docs tab id becomes a link)
 *        --salary "IDR 10 mio"           the salary you asked for (kept in the notes)
 *        --contact "Name <mail>"        recruiter or HR contact
 *        --next 7                       follow up in N working days (default for "applied": Pengaturan, Otomatisasi; 0 = none)
 *        --interview "2026-12-18 14:45" interview time (local time)
 *   pnpm tj set <id> field=value…       notes, next_action_note, next_action_at, contact_name, contact_email,
 *                                       cv_doc_url, cv_doc_label, interview_at, applied_at, salary_offer, starred
 *   pnpm tj add --url <u> --title <t> --company <c> [--location l] [--salary s] [--stage s] [--note n] [--desc-file f]
 *   pnpm tj due                         what is your turn: interviews, follow-ups, forms to send
 *   pnpm tj top [n] [--stage new,shortlisted]     best matches you have not applied to, as in Cari loker
 *   pnpm tj stats                       counts per stage, funnel, backlog, gaps in the records
 *   pnpm tj skip-stale [--days 14] [--apply]      skip unreviewed jobs older than N days (dry run unless --apply)
 *   pnpm tj answers list | import <file.json>     Answer Bank ([{question, answer, tags?}])
 *   pnpm tj applicant [key=value…]      show or set Profile → Applicant details
 *   pnpm tj assistant [claude|codex|antigravity]  show or choose the assistant for the AI work
 *   pnpm tj sources [name=on|off…]      show or switch the extra job sources
 *   pnpm tj ats add <greenhouse|lever|ashby> <slug> [name] | remove <slug> | list
 *   pnpm tj apply <id> [--assistant a] [--step s] [--status s] [--needs t] [--form-url u] [--answers f] [--blanks f]
 *                                       show the assistant's run on a job, or report progress on it
 *   pnpm tj tailor <id>                 make TrackJob's own CV and cover letter for a job (PDF)
 *   pnpm tj mail list | add --company <c> --summary <s> --url <u> --kind reply|draft [--job id] [--needs-reply] [--date d]
 *   pnpm tj logos [--limit 40]          find missing company logos now (the worker does this by itself, slowly)
 *   pnpm tj docs | docs link <link> | docs set <file.json>  where CVs are kept, and what is in the CV Google Doc
 *
 * Add --json to any read command for machine-readable output.
 */
import { cvLabelFor, FOLLOW_UP_NOTE, jobNumber, movedFollowUp, sentOnDay, stagePatch, withSalary } from "../lib/apply-rules";
import { latestApplyRuns } from "../lib/apply-runs";
import { addWorkingDays } from "../lib/working-days";
import fs from "node:fs";
import nextEnv from "@next/env";
import { followApplicant } from "../lib/answer-seeds";
import { runAsOwner } from "../lib/auth";
import { ASSISTANT_IDS, ATS_KINDS, applicantConfigSchema, type AssistantId } from "../lib/config";
import { bestMatches } from "../lib/best-matches";
import { errorText } from "../lib/cli-flags";
import { closeDb, getDb } from "../lib/db";
import { docHome } from "../lib/cv/doc-home";
import { ADDED_BY_HAND, filterReason } from "../lib/filters";
import { TODO_MAX } from "../lib/job-fields";
import { fillLogos } from "../lib/logo-finder";
import { localAppUrl } from "../lib/local-stack";
import * as repo from "../lib/repo";
import { getConfig, setConfig } from "../lib/settings";
import { changeStage, markSent, skipVacancy } from "../lib/stage-hooks";
import { countStaleJobs, skipStaleJobs } from "../lib/stale-jobs";
import { yourTurn } from "../lib/today";
import { interviewAhead, waitingOn } from "../lib/turn";
import { ACTIVE_STAGES, STAGES, STAGE_LABEL, type JobRow, type Stage } from "../lib/types";
import { parseBoard } from "../app/settings/search-config";
import { findByUrl, identify } from "./import-sheet-jobs";
import { apply, docs, mail, tailor } from "./tj-apply";

nextEnv.loadEnvConfig(process.cwd());

const APP = localAppUrl();

// --- Arguments ---------------------------------------------------------------

const BOOLEAN_FLAGS = new Set(["--json", "--apply", "--needs-reply"]);

export function parseArgs(argv: string[]) {
  const pos: string[] = [];
  const opt: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") continue;
    if (!a.startsWith("--")) pos.push(a);
    else if (BOOLEAN_FLAGS.has(a)) opt[a.slice(2)] = "true";
    else {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
      opt[a.slice(2)] = v;
    }
  }
  return { pos, opt };
}

/** N working days (Mon–Fri) after `from`, at 09:00 local time. */
export { addWorkingDays };

/** "field=value". Without "=" there is nothing to save. */
function pair(p: string): [string, string] {
  const eq = p.indexOf("=");
  if (eq < 1) throw new Error(`Write field=value, not "${p}"`);
  return [p.slice(0, eq), p.slice(eq + 1)];
}

/** Anything else is an error: "ya" was once saved as no. */
export function yesNo(value: string): boolean {
  if (/^(1|true|yes|on|ya|iya)$/i.test(value)) return true;
  if (/^(0|false|no|off|tidak|nggak)$/i.test(value)) return false;
  throw new Error(`Use yes or no, not "${value}"`);
}

/** "2026-12-14" or "2026-12-18 14:45" in local time → ISO. */
export function localIso(value: string): string {
  const v = value.trim();
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T12:00:00` : v.replace(" ", "T"));
  // Only this form: JavaScript reads "5" as May 2001, "1/2/2027" as 2 January and "2026-02-31" as 3 March.
  const typed = /^\d{4}-\d{2}-(\d{2})(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/.exec(v);
  if (Number.isNaN(d.getTime()) || !typed || (!typed[2] && d.getDate() !== Number(typed[1]))) throw new Error(`Not a date: "${value}". Use 2026-12-14 or "2026-12-18 14:45".`);
  return d.toISOString();
}

/** What to say about an interview time that was stored, so a slip in the year or an invented hour is seen at once. */
export function interviewNote(typed: string, iso: string, now: Date = new Date()): string {
  const at = new Date(iso).toLocaleString("sv-SE").slice(0, 16);
  const doubts = [
    ...(/^\d{4}-\d{2}-\d{2}$/.test(typed.trim()) ? ["no time given, so 12:00 is only a guess: ask the user"] : []),
    ...(Date.parse(iso) < now.getTime() ? ["this is in the past: check the year"] : []),
  ];
  return `interview ${at}${doubts.length ? ` (${doubts.join("; ")})` : ""}`;
}

/** When an application was sent: a day, or a day and time, that is not still to come. */
export function sentIso(value: string, now: Date = new Date()): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
  const at = day ? sentOnDay(value, now) : new Date(localIso(value));
  if (!at || at > now) throw new Error(`Not a day an application can have been sent: "${value}". Use today or earlier, like 2026-12-14.`);
  return at.toISOString();
}

/** The CV Google Doc without "/edit", or "" when none is saved. */
async function cvDocBase(): Promise<string> {
  return docHome((await getConfig("tailoring")).cvDocUrl)?.url.replace(/\/edit$/, "") ?? "";
}

/** A Google Docs tab id ("t.abc123") becomes a link into the CV doc; a URL stays as it is. */
export function cvUrl(value: string, docBase: string): string {
  if (/^https?:\/\//.test(value)) return value;
  if (!/^(t\.)?[\w-]+$/.test(value)) throw new Error(`Not a CV link: "${value}". Pass a Google Docs link or a tab id like t.abc123.`);
  if (!docBase) throw new Error("--cv got a tab id but the CV Google Doc is not known. Pass the full URL, or save the Doc first: pnpm tj docs link <link>");
  return `${docBase}/edit?tab=${value.startsWith("t.") ? value : `t.${value}`}`;
}

export function parseContact(value: string): { name: string; email: string | null } {
  // "Rina <rina@acme.co>", and also without the brackets: the address must not end up in the name.
  const m = /^(.*?)[\s<(,]*([^\s<>(),]+@[^\s<>(),]+)[>)]?$/.exec(value.trim());
  return m ? { name: m[1].trim(), email: m[2] } : { name: value.trim(), email: null };
}

// --- Output ------------------------------------------------------------------

const day = (v: string | null) => (v ? new Date(v).toLocaleDateString("sv-SE") : "–");
const cut = (s: string | null, n: number) => ((s ?? "").length > n ? `${(s ?? "").slice(0, n - 1)}…` : s ?? "");

function line(j: JobRow, estimate?: number) {
  const score = (j.score !== null ? String(j.score) : estimate !== undefined ? `±${estimate}` : "–").padStart(3);
  const when = j.applied_at ? ` · applied ${day(j.applied_at)}` : "";
  return `#${String(j.id).padEnd(5)} ${score}  ${j.stage.padEnd(12)} ${cut(j.title, 52)} — ${cut(j.company, 30)} · ${cut(j.location, 28)} [${j.source}]${when}`;
}

function print(rows: (JobRow & { rank?: number })[], json: boolean) {
  if (json) console.log(JSON.stringify(rows.map((j) => ({ id: j.id, stage: j.stage, score: j.score, ...(j.score === null && j.rank !== undefined ? { estimate: j.rank } : {}), title: j.title, company: j.company, location: j.location, source: j.source, url: j.url, applied_at: j.applied_at, next_action_at: j.next_action_at, cv_doc_label: j.cv_doc_label, app: `${APP}/jobs/${j.id}` }))));
  else for (const j of rows) console.log(line(j));
}

const SLIM = "id, source, external_id, url, apply_type, title, company, location, salary, posted_at, scraped_at, score, filter_reason, stage, stage_updated_at, applied_at, interview_at, next_action_at, next_action_note, cv_doc_url, cv_doc_label, notes, contact_name, contact_email, salary_offer, starred";

// --- Commands ----------------------------------------------------------------

type Ctx = { ownerId: string; pos: string[]; opt: Record<string, string>; json: boolean };

const FIND_LIMIT = 40;

async function find({ ownerId, pos, json }: Ctx) {
  const text = pos.join(" ").trim();
  if (!text) throw new Error("Usage: tj find <text>");
  const sql = getDb();
  const like = `%${text.replace(/[%_]/g, "\\$&")}%`;
  const rows = await sql<JobRow[]>`
    select ${sql.unsafe(SLIM)} from jobs
    where owner_id = ${ownerId} and (company ilike ${like} or title ilike ${like} or url ilike ${like})
    order by (stage in ${sql(ACTIVE_STAGES)}) desc, (stage = 'skipped') asc, coalesce(applied_at, scraped_at) desc limit ${FIND_LIMIT}`;
  if (!rows.length && !json) console.log(`Nothing in TrackJob matches "${text}".${/\s/.test(text) ? " The words must stand next to each other. Search for the company alone before you say it is not there." : ""}`);
  print(rows, json);
  if (rows.length === FIND_LIMIT && !json) console.log(`Only the first ${FIND_LIMIT} are listed. Use a longer text, or the company.`);
}

export async function show({ pos, json }: Ctx) {
  const id = jobNumber(pos[0]);
  if (!id) throw new Error("Usage: tj show <id>");
  const job = await repo.getJob(id);
  if (!job) throw new Error(`No job #${id}`);
  if (json) return console.log(JSON.stringify({ ...job, description_html: undefined, match_json: undefined }));
  const events = await repo.listEvents(job.id);
  const rows: [string, string | null][] = [
    ["Job", `#${job.id} ${job.title} — ${job.company}`],
    ["Stage", `${STAGE_LABEL[job.stage]} (${job.stage}) since ${day(job.stage_updated_at)}`],
    ["Where", job.location],
    ["Source", `${job.source} · posted ${day(job.posted_at)} · found ${day(job.scraped_at)}`],
    ["Score", job.score === null ? "not rated" : String(job.score)],
    ["Salary", job.salary],
    ["Applied", job.applied_at ? day(job.applied_at) : null],
    ["CV sent", job.cv_doc_url ? `${job.cv_doc_label ?? "CV"} ${job.cv_doc_url}` : null],
    ["Interview", job.interview_at ? new Date(job.interview_at).toLocaleString() : null],
    ["Next", job.next_action_at ? `${day(job.next_action_at)} ${job.next_action_note ?? ""}` : job.next_action_note],
    ["Contact", [job.contact_name, job.contact_email].filter(Boolean).join(" ") || null],
    ["Skipped", job.filter_reason],
    ["Notes", job.notes],
    ["Posting", job.url],
    ["Job ad", job.description_text ? `${job.description_text.length} characters. To read it: pnpm tj show ${job.id} --json` : "not saved. Open the posting"],
    ["App", `${APP}/jobs/${job.id}`],
  ];
  for (const [k, v] of rows) if (v) console.log(`${k.padEnd(10)} ${v}`);
  for (const e of events.slice(0, 8)) console.log(`  ${day(e.at)} ${e.type}${e.to_stage ? ` → ${e.to_stage}` : ""}${e.message ? `: ${cut(e.message, 500)}` : ""}`);
}

const STAGE_OPTIONS = ["note", "date", "cv", "cv-label", "salary", "contact", "next", "interview"];

/** A misspelled option must not look like one that worked. */
function checkOptions(opt: Record<string, string>, known: string[]) {
  const unknown = Object.keys(opt).find((o) => o !== "json" && !known.includes(o));
  if (unknown) throw new Error(`Unknown option --${unknown}. ${known.length ? `Options: ${known.map((o) => `--${o}`).join(", ")}` : "This command has no options."}`);
}

export async function stage({ pos, opt }: Ctx) {
  const target = pos[pos.length - 1] as Stage;
  const ids = pos.slice(0, -1).map(jobNumber);
  if (!STAGES.includes(target) || !ids.length || !ids.every((n) => n !== null)) throw new Error(`Usage: tj stage <id…> <stage>. Stages: ${STAGES.join(", ")}`);
  // Read every option first: a bad date must not leave a job that is moved but not recorded.
  checkOptions(opt, STAGE_OPTIONS);
  const appliedAt = opt.date ? sentIso(opt.date) : undefined;
  const cv = opt.cv ? cvUrl(opt.cv, await cvDocBase()) : undefined;
  const interviewAt = opt.interview ? localIso(opt.interview) : undefined;
  if (opt.next !== undefined && !/^\d{1,3}$/.test(opt.next)) throw new Error("--next must be a number of working days, 0 for none");
  const { followUpAfterDays } = await getConfig("automation");
  for (const id of ids) {
    const before = await repo.getJob(id);
    if (!before) {
      console.log(`#${id}: not found`);
      process.exitCode = 1;
      continue;
    }
    const copies = target === "skipped" ? await skipVacancy(id, opt.note) : (await changeStage(id, target, opt.note), []);
    const moved = { ...before, ...stagePatch(before, target) };
    const patch: Partial<JobRow> = {};
    if (appliedAt) patch.applied_at = appliedAt;
    if (cv) {
      patch.cv_doc_url = cv;
      patch.cv_doc_label = opt["cv-label"] ?? cvLabelFor(before, cv) ?? "CV";
    } else if (opt["cv-label"]?.trim()) patch.cv_doc_label = opt["cv-label"].trim();
    if (opt.contact) {
      const c = parseContact(opt.contact);
      if (c.name) patch.contact_name = c.name;
      if (c.email) patch.contact_email = c.email;
    }
    if (interviewAt) patch.interview_at = interviewAt;
    if (opt.salary?.trim()) patch.notes = withSalary(moved.notes, opt.salary);
    // A date from before it was sent was about sending it, not about following up.
    const next = opt.next !== undefined ? Number(opt.next) : target === "applied" && (["new", "shortlisted", "ready", "skipped"].includes(before.stage) || !before.next_action_at) ? followUpAfterDays : 0;
    if (next > 0) {
      patch.next_action_at = addWorkingDays(patch.applied_at ? new Date(patch.applied_at) : new Date(), next).toISOString();
      if (!moved.next_action_note) patch.next_action_note = FOLLOW_UP_NOTE;
    } else if (opt.next !== undefined) patch.next_action_at = null;
    else if (appliedAt && target === "applied") Object.assign(patch, movedFollowUp(before, appliedAt, followUpAfterDays));
    // Closed applications need no follow-up.
    if (["rejected", "withdrawn", "skipped", "accepted"].includes(target)) patch.next_action_at = null;
    if (Object.keys(patch).length) await repo.updateJob(id, patch);
    const after = (await repo.getJob(id))!;
    console.log(`#${id} ${before.stage} → ${after.stage}  ${cut(after.title, 50)} — ${cut(after.company, 30)}${after.applied_at ? ` · applied ${day(after.applied_at)}` : ""}${after.next_action_at ? ` · follow up ${day(after.next_action_at)}` : ""}${opt.interview && interviewAt ? ` · ${interviewNote(opt.interview, interviewAt)}` : ""}`);
    if (copies.length) console.log(`  also skipped, the same job on another site: ${copies.map((c) => `#${c}`).join(", ")}`);
  }
}

const SETTABLE = ["notes", "next_action_note", "next_action_at", "contact_name", "contact_email", "cv_doc_url", "cv_doc_label", "interview_at", "applied_at", "salary_offer", "starred", "waiting_on", "todo"] as const;
const DATE_FIELDS = new Set(["next_action_at", "interview_at"]);

export async function set({ pos }: Ctx) {
  const id = jobNumber(pos[0]);
  const pairs = pos.slice(1);
  if (!id || !pairs.length) throw new Error(`Usage: tj set <id> field=value…  Fields: ${SETTABLE.join(", ")}`);
  const patch: Record<string, string | number | null> = {};
  let note = "";
  for (const p of pairs) {
    const [key, raw] = pair(p);
    const value = raw.trim();
    if (!(SETTABLE as readonly string[]).includes(key)) throw new Error(`Cannot set "${key}". Fields: ${SETTABLE.join(", ")}`);
    if (value === "") patch[key] = key === "starred" ? 0 : null;
    else if (key === "applied_at") patch[key] = sentIso(value);
    else if (DATE_FIELDS.has(key)) {
      const at = localIso(value);
      patch[key] = at;
      if (key === "interview_at") note = ` · ${interviewNote(value, at)}`;
    } else if (key === "contact_email" && !/^[^\s@<>]+@[^\s@<>]+$/.test(value)) throw new Error(`Not a mail address: "${value}". The name goes in contact_name`);
    else if (key === "starred") patch[key] = yesNo(value) ? 1 : 0;
    else if (key === "cv_doc_url") patch[key] = cvUrl(value, await cvDocBase());
    else if (key === "waiting_on" && value !== "me" && value !== "them") throw new Error("waiting_on is me, them, or empty (TrackJob decides)");
    else if (key === "todo" && [...value].length > TODO_MAX) throw new Error(`todo is at most ${TODO_MAX} characters, this is ${[...value].length}`);
    else patch[key] = value;
  }
  const before = await repo.getJob(id);
  if (!before) throw new Error(`No job #${id}`);
  if (patch.cv_doc_url !== undefined && patch.cv_doc_label === undefined && cvLabelFor(before, patch.cv_doc_url as string | null) !== before.cv_doc_label) patch.cv_doc_label = null;
  if (typeof patch.applied_at === "string" && patch.next_action_at === undefined) Object.assign(patch, movedFollowUp(before, patch.applied_at, (await getConfig("automation")).followUpAfterDays));
  await repo.updateJob(id, patch as Partial<JobRow>);
  console.log(`#${id} updated: ${Object.keys(patch).join(", ")}${note}`);
}

async function add({ ownerId, opt, json }: Ctx) {
  if (!opt.url || !opt.title?.trim() || !opt.company?.trim()) throw new Error("Usage: tj add --url <u> --title <t> --company <c> [--location l] [--salary s] [--stage s] [--note n] [--desc-file f]");
  const target = (opt.stage ?? "new") as Stage;
  if (!STAGES.includes(target)) throw new Error(`Unknown stage "${opt.stage}". Stages: ${STAGES.join(", ")}`);
  if (!/^https?:\/\/[^/\s]+\.\S+$/i.test(opt.url.trim())) throw new Error(`--url must be a web address, like https://example.com/jobs/1. Not "${opt.url}"`);
  const postedAt = opt.posted ? localIso(opt.posted) : null;
  const sql = getDb();
  const id = identify(opt.url);
  const source = id.source === "duet" ? "manual" : id.source;
  const externalId = id.source === "duet" ? id.external_id.replace(/^duet:/, "manual:") : id.external_id;
  const [byId] = await sql<JobRow[]>`select ${sql.unsafe(SLIM)} from jobs where owner_id = ${ownerId} and source = ${source} and external_id = ${externalId}`;
  const dup = byId ?? (await findByUrl(ownerId, id.url)) ?? (await repo.findDuplicate(opt.company, opt.title));
  if (dup) {
    const existing = await repo.getJob(dup.id);
    if (json) console.log(JSON.stringify({ status: "dup", id: dup.id, stage: existing?.stage }));
    else console.log(`Already in TrackJob:\n${existing ? line(existing) : `#${dup.id}`}`);
    return;
  }
  const desc = opt["desc-file"] ? fs.readFileSync(opt["desc-file"], "utf8").trim() : "";
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const job = {
    source,
    external_id: externalId,
    url: id.url,
    apply_type: "external" as const,
    title: opt.title.trim(),
    company: opt.company.trim(),
    company_url: null,
    company_logo: null,
    location: opt.location ?? null,
    employment_type: null,
    seniority: null,
    industries: null,
    job_function: null,
    description_html: desc ? `<p>${esc(desc).replace(/\n/g, "<br>")}</p>` : null,
    description_text: desc || null,
    posted_at: postedAt,
    applicants: null,
    salary: opt.salary ?? null,
    search_query: opt.note ? `${ADDED_BY_HAND} · ${opt.note}`.slice(0, 500) : ADDED_BY_HAND,
  };
  // A job you add by hand is one you chose: the filters only warn.
  const warn = filterReason(job, await getConfig("search"));
  const newId = await repo.insertJob({ ...job, filter_reason: null });
  if (!newId) throw new Error("Insert failed (a job with this source and id exists).");
  // Already sent: it gets the follow-up that `tj stage <id> applied` gives.
  if (target === "applied") await markSent(newId, opt.note ?? ADDED_BY_HAND);
  else if (target !== "new") await changeStage(newId, target, opt.note);
  if (json) console.log(JSON.stringify({ status: "added", id: newId, stage: target, filter_warning: warn }));
  else console.log(`Added #${newId} (${target})${warn ? ` · note: your filters would skip it (${warn})` : ""}  ${APP}/jobs/${newId}`);
}

export async function due({ json }: Ctx) {
  const automation = await getConfig("automation");
  const [open, runs, dated, past] = await Promise.all([
    repo.listJobs({ stages: ["ready", ...ACTIVE_STAGES], limit: 2000 }), latestApplyRuns(), repo.upcomingInterviews(), repo.followUpsDue(automation.followUpAfterDays),
  ]);
  const interviews = dated.filter((j) => interviewAhead(j, new Date()));
  const { followUps, ready, stuck } = yourTurn(open, runs);
  // Hari ini leaves these out: nothing to do without anyone to write to, or it is their turn.
  const waiting = past.filter((j) => waitingOn(j) === "them");
  const brief = (j: JobRow) => ({ id: j.id, title: j.title, company: j.company });
  if (json) return console.log(JSON.stringify({ interviews: interviews.map((j) => ({ ...brief(j), interview_at: j.interview_at, stage: j.stage })), followUps: followUps.map((j) => ({ ...brief(j), stage: j.stage, applied_at: j.applied_at, next_action_at: j.next_action_at, next_action_note: j.next_action_note, todo: j.todo, contact_email: j.contact_email })), needsYou: stuck.map((j) => ({ ...brief(j), needs: runs.get(j.id)?.needs })), ready: ready.map(brief), waiting: waiting.map(brief) }));
  console.log(`Interviews (${interviews.length})`);
  for (const j of interviews) console.log(`  ${new Date(j.interview_at!).toLocaleString("sv-SE").slice(0, 16)}  #${j.id} ${cut(j.title, 50)} — ${j.company} (${j.stage})`);
  console.log(`\nFollow-ups due (${followUps.length})`);
  for (const j of followUps) {
    const what = j.todo ?? j.next_action_note;
    // A date still to come is when to check again: the task itself is due now.
    const at = j.next_action_at && Date.parse(j.next_action_at) <= Date.now() ? day(j.next_action_at) : "now".padEnd(10);
    console.log(`  ${at}  #${j.id} ${cut(j.title, 46)} — ${cut(j.company, 28)} (${j.stage})${what ? ` · ${cut(what, 60)}` : ""}`);
  }
  console.log(`\nThe assistant needs you (${stuck.length})`);
  for (const j of stuck) console.log(`  #${j.id} ${cut(j.title, 46)} — ${cut(j.company, 28)} · ${runs.get(j.id)?.needs ?? ""}`);
  console.log(`\nNot sent yet (${ready.length})`);
  for (const j of ready) console.log(`  ${line(j)}`);
  if (waiting.length) console.log(`\nNo reply yet, and nothing to do: ${waiting.length}. To follow one up, set who to write to: pnpm tj set <id> contact_email=<mail>`);
}

export async function top({ ownerId, pos, opt, json }: Ctx) {
  const n = Number(pos[0] ?? 15);
  if (!Number.isInteger(n) || n < 1) throw new Error(`Usage: tj top [n]. n is a whole number, 1 or more, not "${pos[0]}"`);
  // The list of Cari loker, so the chat and the app name the same jobs: without a role the user already
  // applied to, and without the second copy of one vacancy.
  if (opt.stage === undefined) {
    const jobs = (await bestMatches()).jobs.slice(0, n);
    if (json) return print(jobs, json);
    for (const j of jobs) console.log(line(j, j.score === null ? j.rank : undefined));
    if (jobs.some((j) => j.score === null)) console.log("± is a guess from keywords: the AI has not rated that job yet.");
    if (!jobs.length) console.log("No best matches now. Run pnpm hunt, or look at every job that waits: pnpm tj top --stage new,shortlisted");
    return;
  }
  const stages = opt.stage.split(",").map((s) => s.trim()) as Stage[];
  const bad = stages.find((s) => !STAGES.includes(s));
  if (bad !== undefined) throw new Error(`Unknown stage "${bad}". Stages: ${STAGES.join(", ")}`);
  const sql = getDb();
  const rows = await sql<JobRow[]>`
    select ${sql.unsafe(SLIM)} from jobs where owner_id = ${ownerId} and stage in ${sql(stages)} and filter_reason is null
    order by starred desc, score desc nulls last, posted_at desc nulls last limit ${n}`;
  print(rows, json);
}

async function stats({ ownerId, json }: Ctx) {
  const sql = getDb();
  const [counts, funnel] = await Promise.all([repo.stageCounts(), repo.applicationTotals()]);
  const [gaps] = await sql<Record<string, number>[]>`
    select
      count(*) filter (where stage = 'new' and filter_reason is null)::int as unreviewed,
      count(*) filter (where stage = 'new' and filter_reason is null and score is null)::int as unrated,
      count(*) filter (where stage = 'new' and filter_reason is null and scraped_at < now() - interval '14 days')::int as unreviewed_over_14d,
      count(*) filter (where stage in ${sql(ACTIVE_STAGES)} and applied_at is null)::int as active_without_applied_date,
      count(*) filter (where stage in ${sql(ACTIVE_STAGES)} and cv_doc_url is null)::int as active_without_cv,
      count(*) filter (where stage in ${sql(ACTIVE_STAGES)} and next_action_at is null)::int as active_without_follow_up,
      count(*) filter (where scraped_at > now() - interval '24 hours' and filter_reason is null)::int as found_last_24h
    from jobs where owner_id = ${ownerId}`;
  const [{ answers }] = await sql<{ answers: number }[]>`select count(*)::int as answers from answers where owner_id = ${ownerId}`;
  if (json) return console.log(JSON.stringify({ stages: counts, funnel, ...gaps, answers }));
  console.log(STAGES.filter((s) => counts[s]).map((s) => `${s} ${counts[s]}`).join(" · "));
  console.log(`Funnel: applied ${funnel.sent} → replied ${funnel.replied} → advanced ${funnel.advanced} → interview ${funnel.interview} → offer ${funnel.offer}`);
  for (const [k, v] of Object.entries(gaps)) console.log(`${k.replace(/_/g, " ").padEnd(30)} ${v}`);
  console.log(`${"answer bank rows".padEnd(30)} ${answers}`);
}

async function skipStale({ opt }: Ctx) {
  const days = Number(opt.days ?? 14);
  if (!Number.isInteger(days) || days < 1) throw new Error("--days must be a whole number, 1 or more");
  if (!opt.apply) return console.log(`${await countStaleJobs(days)} unreviewed jobs are older than ${days} days. Run again with --apply to skip them (starred jobs are kept).`);
  console.log(`Skipped ${await skipStaleJobs(days)} jobs (not reviewed within ${days} days). Undo one with: pnpm tj stage <id> new`);
}

/** The file of `tj answers import`. All or nothing: an answer that is left out would only be missed on the next form. */
export function readAnswers(raw: string): { question: string; answer: string; tags?: string }[] {
  const shape = 'The file must be a JSON list of {"question": "...", "answer": "...", "tags": "..."}';
  let rows: unknown;
  try {
    rows = JSON.parse(raw);
  } catch {
    throw new Error(`Not valid JSON. ${shape}`);
  }
  if (!Array.isArray(rows)) throw new Error(shape);
  const seen = new Map<string, number>();
  return rows.map((r: Record<string, unknown> | null, i) => {
    const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
    const [question, answer] = [text(r?.question), text(r?.answer)];
    if (!question || !answer) throw new Error(`Entry ${i + 1} has no question or no answer. ${shape}`);
    // Two rows for one question: a form could get either of them.
    const first = seen.get(question.toLowerCase());
    if (first) throw new Error(`Entries ${first} and ${i + 1} are the same question: "${question}". Keep one of them.`);
    seen.set(question.toLowerCase(), i + 1);
    return { question, answer, ...(r?.tags != null ? { tags: Array.isArray(r.tags) ? r.tags.join(",") : String(r.tags) } : {}) };
  });
}

export async function answers({ pos, json }: Ctx) {
  if (pos[0] === "import") {
    if (!pos[1]) throw new Error("Usage: tj answers import <file.json>");
    const rows = readAnswers(fs.readFileSync(pos[1], "utf8"));
    const existing = new Map((await repo.listAnswers()).map((r) => [r.question.trim().toLowerCase(), r]));
    let added = 0;
    let updated = 0;
    for (const r of rows) {
      const old = existing.get(r.question.trim().toLowerCase());
      if (old && old.answer.trim() === r.answer.trim()) continue;
      await repo.upsertAnswer({ id: old?.id, question: r.question.trim(), answer: r.answer.trim(), tags: r.tags ?? old?.tags ?? "imported" });
      if (old) updated++;
      else added++;
    }
    return console.log(`Answer Bank: ${added} added, ${updated} updated, ${rows.length - added - updated} unchanged.`);
  }
  if (pos[0] && pos[0] !== "list") throw new Error("Usage: tj answers list | tj answers import <file.json>");
  const rows = await repo.listAnswers();
  if (json) return console.log(JSON.stringify(rows));
  // In full: these answers go into forms.
  for (const r of rows) console.log(`${r.question.padEnd(72)} ${r.answer}${r.tags ? `  [${r.tags}]` : ""}`);
  console.log(`${rows.length} answers.`);
}

async function applicant({ pos, json }: Ctx) {
  const current = await getConfig("applicant");
  if (!pos.length) return console.log(json ? JSON.stringify(current) : Object.entries(current).map(([k, v]) => `${k.padEnd(20)} ${Array.isArray(v) ? v.join(", ") : v}`).join("\n"));
  const keys = Object.keys(applicantConfigSchema.shape);
  const next: Record<string, unknown> = { ...current };
  for (const p of pos) {
    const [key, value] = pair(p);
    if (!keys.includes(key)) throw new Error(`Unknown field "${key}". Fields: ${keys.join(", ")}`);
    next[key] = key === "willingToRelocate" ? yesNo(value) : key === "preferredLocations" ? value.split(",").map((s) => s.trim()).filter(Boolean) : value;
  }
  await followApplicant(current, await setConfig("applicant", next));
  console.log(`Applicant details updated: ${pos.map((p) => p.split("=")[0]).join(", ")}`);
}

/** Without a name: prints only the id (setup.sh reads it). */
export async function assistant({ pos }: Ctx) {
  const llm = await getConfig("llm");
  const id = pos[0] as AssistantId | undefined;
  if (!id) return console.log(llm.assistant);
  if (!ASSISTANT_IDS.includes(id)) throw new Error(`Unknown assistant "${id}". Use one of: ${ASSISTANT_IDS.join(", ")}`);
  if (id !== llm.assistant) await setConfig("llm", { ...llm, assistant: id });
  console.log(`Assistant: ${id}`);
}

const SOURCE_SWITCHES = ["kalibrr", "jobstreet", "glints", "gigs", "web", "threads", "remote", "ats", "dealls", "techinasia", "karirhub", "mycareersfuture", "session-threads", "session-linkedin"] as const;

async function sources({ pos }: Ctx) {
  const cfg = await getConfig("search");
  const xs = cfg.extraSources;
  const state = (): Record<(typeof SOURCE_SWITCHES)[number], boolean> => ({
    kalibrr: xs.kalibrr, jobstreet: xs.jobstreet, glints: xs.glintsBrowser, gigs: xs.gigs,
    web: xs.agentReach.enabled && xs.agentReach.web, threads: xs.agentReach.enabled && xs.agentReach.threads,
    remote: cfg.remoteBoards.enabled, ats: xs.ats.enabled,
    dealls: xs.boards.dealls, techinasia: xs.boards.techinasia, karirhub: xs.boards.karirhub, mycareersfuture: xs.boards.mycareersfuture,
    "session-threads": xs.sessionFallback.threads, "session-linkedin": xs.sessionFallback.linkedin,
  });
  for (const p of pos) {
    const [name, v] = p.split("=");
    if (!(SOURCE_SWITCHES as readonly string[]).includes(name) || !/^(on|off)$/.test(v ?? "")) throw new Error(`Use name=on|off. Names: ${SOURCE_SWITCHES.join(", ")}`);
    const on = v === "on";
    if (name === "kalibrr" || name === "jobstreet" || name === "gigs") xs[name] = on;
    else if (name === "glints") xs.glintsBrowser = on;
    else if (name === "web") Object.assign(xs.agentReach, { web: on, enabled: on || xs.agentReach.threads });
    else if (name === "threads") Object.assign(xs.agentReach, { threads: on, enabled: on || xs.agentReach.web });
    else if (name === "remote") cfg.remoteBoards.enabled = on;
    else if (name === "ats") xs.ats.enabled = on;
    else if (name === "session-threads") xs.sessionFallback.threads = on;
    else if (name === "session-linkedin") xs.sessionFallback.linkedin = on;
    else xs.boards[name as keyof typeof xs.boards] = on;
  }
  if (pos.length) await setConfig("search", cfg);
  console.log(Object.entries(state()).map(([k, v]) => `${k.padEnd(18)} ${v ? "on" : "off"}`).join("\n"));
  console.log(`career boards       ${xs.ats.companies.length} companies (pnpm tj ats list)`);
}

export async function ats({ pos }: Ctx) {
  const cfg = await getConfig("search");
  const a = cfg.extraSources.ats;
  if (pos[0] === "add") {
    const [, given, address, ...name] = pos;
    if (!(ATS_KINDS as readonly string[]).includes(given) || !address) throw new Error(`Usage: tj ats add <${ATS_KINDS.join("|")}> <slug> [name]`);
    const board = parseBoard(address, given as (typeof ATS_KINDS)[number]);
    if (!board) throw new Error(`Not a career board: "${address}". Use the name in its address, like acme in jobs.lever.co/acme`);
    const { ats: kind, slug } = board;
    if (a.companies.some((c) => c.ats === kind && c.slug === slug)) return console.log(`${kind}/${slug} is already listed.`);
    a.companies.push({ ats: kind, slug, name: name.join(" ") });
    await setConfig("search", cfg);
    return console.log(`Added ${kind}/${slug}. ${a.companies.length} companies.${a.enabled ? "" : " Switch the source on: pnpm tj sources ats=on"}`);
  }
  if (pos[0] === "remove") {
    if (!pos[1]) throw new Error("Usage: tj ats remove <slug>");
    const before = a.companies.length;
    a.companies = a.companies.filter((c) => c.slug !== pos[1]);
    if (a.companies.length === before) throw new Error(`No career board "${pos[1]}". See: pnpm tj ats list`);
    await setConfig("search", cfg);
    return console.log(`Removed ${before - a.companies.length}. ${a.companies.length} companies.`);
  }
  if (pos[0] && pos[0] !== "list") throw new Error("Usage: tj ats list | tj ats add … | tj ats remove <slug>");
  for (const c of a.companies) console.log(`${c.ats.padEnd(11)} ${c.slug.padEnd(28)} ${c.name}`);
  console.log(`${a.companies.length} companies · ${a.enabled ? "on" : "off"} · locations: ${a.locationKeywords.join(", ")}`);
}

async function logos({ opt, json }: Ctx) {
  const limit = Number(opt.limit ?? 40);
  if (!Number.isInteger(limit) || limit < 0) throw new Error("--limit must be a whole number, for example 40");
  const r = await fillLogos({ limit, progress: json ? undefined : (m) => console.log(m) });
  console.log(json ? JSON.stringify(r) : `${r.found} logos found, ${r.borrowed} jobs took one from another job of the same company. ${r.left} companies left to try.`);
}

const COMMANDS: Record<string, (c: Ctx) => Promise<void>> = { find, show, stage, set, add, due, top, stats, "skip-stale": skipStale, answers, applicant, assistant, sources, ats, apply, tailor, mail: (c) => mail(c, localIso), docs, logos };

const OPTIONS: Record<string, string[]> = {
  stage: STAGE_OPTIONS,
  add: ["url", "title", "company", "location", "salary", "stage", "note", "desc-file", "posted"],
  top: ["stage"],
  "skip-stale": ["days", "apply"],
  logos: ["limit"],
  mail: ["company", "summary", "url", "kind", "job", "needs-reply", "date"],
};

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const run = COMMANDS[cmd ?? ""];
  if (!run) {
    console.log(`Usage: pnpm tj <${Object.keys(COMMANDS).join("|")}> …  (see the top of src/scripts/tj.ts)`);
    process.exitCode = cmd ? 1 : 0;
    return;
  }
  const { pos, opt } = parseArgs(rest);
  // `apply` checks its own.
  if (cmd !== "apply") checkOptions(opt, OPTIONS[cmd] ?? []);
  const [owner] = await getDb()<{ id: string }[]>`select id from auth.users order by created_at limit 1`;
  if (!owner) throw new Error("No user found. Open TrackJob once so the user is created.");
  await runAsOwner(owner.id, () => run({ ownerId: owner.id, pos, opt, json: opt.json === "true" }));
}

if (process.argv[1]?.endsWith("tj.ts"))
  main()
    .catch((e) => {
      console.error(errorText(e));
      process.exitCode = 1;
    })
    .finally(() => closeDb());
