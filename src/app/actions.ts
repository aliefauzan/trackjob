"use server";

import { docHome, docLink, parseDocHome } from "@/lib/cv/doc-home";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { mergeEdits, type ApplicantConfig } from "@/lib/config";
import { uploadDir } from "@/lib/upload-path";
import * as repo from "@/lib/repo";
import {
  getConfig,
  getProfile,
  setConfig,
  setProfile,
} from "@/lib/settings";
import { readJobFields } from "@/lib/job-fields";
import { cvLabelFor, FOLLOW_UP_NOTE, sentOnDay, stagePatch, withSalary } from "@/lib/apply-rules";

import { webUrl } from "@/lib/chrome-tab";
import { changeStage, markSent, skipVacancy } from "@/lib/stage-hooks";
import { addWorkingDays } from "@/lib/working-days";
import { cv2Schema, isCv2 } from "@/lib/cv/cv2";
import { cvSourceKind, docxText, fetchGoogleDocText } from "@/lib/cv/read-source";
import { fullLink } from "@/lib/cv/safe-href";
import { applicantFromCv, cvFromMasterData, normalizeCvDocUrl, ownMasterData } from "@/lib/cv/master-docs";
import { ACTIVE_STAGES, cvSchema, STAGE_LABEL, STAGES, TASK_TYPES, type JobRow, type Stage, type TaskType } from "@/lib/types";
import { refilterJobs } from "@/lib/filters";
import { followApplicant, saveAnswerSeeds } from "@/lib/answer-seeds";
import { currentOwnerId } from "@/lib/auth";
import { NOT_YOURS, ownsThisComputer } from "@/lib/this-computer";
import { applySourcePreset } from "@/lib/onboarding";
import { readSessionStatus, type SessionSiteName } from "@/lib/session-status";
import { appendMessage, asRelation, cleanProfileUrl, readThread } from "@/lib/outreach";
import { ASSISTANTS, modelFor } from "@/lib/llm/assistants";
import { runLightweight } from "@/lib/llm/lightweight";
import { runWriting } from "@/lib/llm/writing";

const refresh = () => revalidatePath("/", "layout");
const JOB_GONE = "Loker ini sudah dihapus. Muat ulang halamannya.";

// --- Config ----------------------------------------------------------------

/** `base`: what the form was loaded with. Only what changed since then is saved, so a tab left open keeps what the CLI saved. */
export async function saveApplicant(base: ApplicantConfig, value: ApplicantConfig) {
  try {
    const before = await getConfig("applicant");
    const saved = await setConfig("applicant", mergeEdits(base, value, before));
    await followApplicant(before, saved);
    refresh();
    return { ok: true as const, value: saved };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function testLightweightAi() {
  try {
    const result = await runLightweight({
      schema: z.object({ status: z.literal("ok"), message: z.string() }),
      system: "You test an AI connection. Return status 'ok' and a short confirmation message.",
      prompt: "Confirm this connection works.",
      timeoutMs: 60_000,
    });
    const llm = await getConfig("llm");
    const model = llm.lightweightProvider === "assistant" ? modelFor(llm, "light") || ASSISTANTS[llm.assistant].label : llm.lightweightApiModel;
    return { ok: true as const, message: `${model}: ${result.message}` };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function testWritingAi() {
  try {
    const result = await runWriting({
      schema: z.object({ status: z.literal("ok"), message: z.string() }),
      system: "You test an AI connection. Return status 'ok' and a short confirmation message.",
      prompt: "Confirm this writing and research connection works.",
      timeoutMs: 60_000,
    });
    const llm = await getConfig("llm");
    const model = llm.writingProvider === "assistant" ? modelFor(llm, "writing") || ASSISTANTS[llm.assistant].label : llm.writingApiModel;
    return { ok: true as const, message: `${model}: ${result.message}` };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

// --- Tasks -----------------------------------------------------------------

export async function runTask(type: TaskType, payload: Record<string, unknown> = {}) {
  // A browser can send anything here. Reading a CV names a file on this computer, so only `uploadCv` may ask for that.
  if (typeof type !== "string" || !TASK_TYPES.includes(type) || type === "parse_cv" || !payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false as const, error: "Permintaannya nggak dikenal. Muat ulang halamannya." };
  }
  if (type === "signin" && !(await ownsThisComputer(await currentOwnerId()))) return { ok: false as const, error: NOT_YOURS };
  if (["tailor", "score", "prep", "message", "outreach", "pipeline"].includes(type) && !(await getProfile()).cv) {
    return { ok: false as const, error: "Isi CV utama lo dulu di Profil." };
  }
  const jobId = typeof payload.jobId === "number" ? payload.jobId : Array.isArray(payload.jobIds) && payload.jobIds.length === 1 ? Number(payload.jobIds[0]) : null;
  if (jobId != null && !(await repo.getJob(jobId))) return { ok: false as const, error: JOB_GONE };
  const id = await repo.enqueueTask(type, payload);
  refresh();
  return { ok: true as const, taskId: id };
}

export async function cancelTask(id: number) {
  await repo.cancelTask(id);
  refresh();
}

// --- Jobs ------------------------------------------------------------------


/** `seen` is the stage the button was drawn for. A tab left open must not undo what happened to the job since. */
export async function setJobStage(jobId: number, stage: Stage, message?: string, seen?: Stage) {
  if (!STAGES.includes(stage)) throw new Error("Invalid stage");
  if (seen) {
    const now = (await repo.getJob(jobId))?.stage;
    // New to Terpilih is the AI rating at work, not a decision.
    const same = (a: Stage | undefined, b: Stage) => a === b || (a != null && [a, b].every((s) => s === "new" || s === "shortlisted"));
    // Somebody made the same choice already: nothing to refuse, and nothing to do.
    if (now !== stage && !same(now, seen)) {
      refresh();
      return { ok: false as const, error: now ? `Nggak jadi disimpan: loker ini sudah pindah ke ${STAGE_LABEL[now]}. Halamannya sudah diperbarui.` : JOB_GONE };
    }
  }
  // Also after a rejection by mistake: the follow-up went away with it.
  await (stage === "applied" ? markSent : stage === "skipped" ? skipVacancy : (id: number, why?: string) => changeStage(id, stage, why))(jobId, message);
  refresh();
}

/**
 * "I applied": move the job to Applied and record what was sent, in one step.
 * Records the date, the CV that went out, the salary you entered and when to follow up,
 * so you never have to ask later which CV or which number you sent.
 */
export async function markApplied(jobId: number, formData: FormData) {
  const before = await repo.getJob(jobId);
  if (!before) return { ok: false as const, error: "Lokernya nggak ketemu." };
  // A page left open since before the reply came: "applied" would throw the job back.
  if (before.stage === "accepted" || (before.stage !== "applied" && ACTIVE_STAGES.includes(before.stage))) {
    return { ok: false as const, error: `Lamaran ini sudah sampai tahap ${STAGE_LABEL[before.stage]}. Muat ulang halamannya.` };
  }
  const text = (k: string) => String(formData.get(k) ?? "").trim();
  const patch: Partial<JobRow> = {};
  const date = text("applied_on");
  if (date) {
    const at = sentOnDay(date);
    if (!at) return { ok: false as const, error: "Tanggal kirimnya belum bener. Pilih hari ini atau sebelumnya." };
    patch.applied_at = at.toISOString();
  }
  const cv = text("cv_doc_url");
  if (cv) {
    const url = normalizeCvDocUrl(cv, docHome((await getConfig("tailoring")).cvDocUrl)) ?? webUrl(cv)?.toString();
    if (!url) return { ok: false as const, error: "CV: tempel link (Google Docs, Drive) atau id tab kayak t.abc123." };
    patch.cv_doc_url = url;
    patch.cv_doc_label = text("cv_doc_label").slice(0, 120) || cvLabelFor(before, url) || "CV";
  } else {
    if (text("cv_doc_label")) patch.cv_doc_label = text("cv_doc_label").slice(0, 120);
    // Emptied in the dialog: the linked CV is not the one that went out.
    if (before.cv_doc_url && formData.has("cv_doc_url")) Object.assign(patch, { cv_doc_url: null, cv_doc_label: text("cv_doc_label").slice(0, 120) || null });
  }
  // What is left on the job once it is sent: the note about sending it has moved to the notes.
  const sent = { ...before, ...stagePatch(before, "applied") };
  const salary = text("salary_asked").slice(0, 80);
  if (salary) patch.notes = withSalary(sent.notes, salary);
  const days = Math.max(0, Math.min(60, Math.round(Number(text("follow_up_days") || 0))));
  if (days > 0) {
    patch.next_action_at = addWorkingDays(patch.applied_at ? new Date(patch.applied_at) : new Date(), days).toISOString();
    patch.next_action_note = sent.next_action_note || FOLLOW_UP_NOTE;
  } else patch.next_action_at = null;
  await changeStage(jobId, "applied", "Lo kirim sendiri");
  if (Object.keys(patch).length) await repo.updateJob(jobId, patch);
  refresh();
  return { ok: true as const };
}

/** Saves the "Ubah info" dialog. Which fields it may change, and their rules: lib/job-fields.ts. */
export async function updateJobDetails(jobId: number, formData: FormData) {
  const read = readJobFields(formData);
  if (!read.ok) return read;
  const { patch } = read;
  const before = await repo.getJob(jobId);
  if (!before) return { ok: false as const, error: JOB_GONE };
  await repo.updateJob(jobId, patch);
  if (patch.interview_at && patch.interview_at !== before.interview_at) {
    await repo.addEvent(jobId, "interview", `Interview scheduled for ${new Date(patch.interview_at).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}`);
  }
  refresh();
  return { ok: true as const };
}

/** Link the CV that was actually sent (a tab in the CV Google Doc) to a job. Empty clears it. */
export async function setCvDoc(jobId: number, formData: FormData) {
  const raw = String(formData.get("cv_doc_url") ?? "").trim();
  const label = String(formData.get("cv_doc_label") ?? "").trim().slice(0, 120) || null;
  const before = await repo.getJob(jobId);
  if (!before) return { ok: false as const, error: JOB_GONE };
  if (!raw) {
    // Without a link before, the name stands on its own: "Sudah gw kirim" stores one like that.
    await repo.updateJob(jobId, { cv_doc_url: null, cv_doc_label: before.cv_doc_url ? null : label });
    refresh();
    return { ok: true as const };
  }
  // "Sudah gw kirim" also takes a Drive link. Left as it was, it must not block a new name.
  const url = raw === before.cv_doc_url ? raw : normalizeCvDocUrl(raw, docHome((await getConfig("tailoring")).cvDocUrl));
  if (!url) return { ok: false as const, error: "Tempel link Google Docs atau id tab, contohnya t.abc123." };
  await repo.updateJob(jobId, { cv_doc_url: url, cv_doc_label: label });
  if (before.cv_doc_url !== url) await repo.addEvent(jobId, "system", `CV linked: ${label ?? url}`);
  refresh();
  return { ok: true as const };
}

export async function addNote(jobId: number, formData: FormData) {
  const text = String(formData.get("note") ?? "").trim();
  if (!(await repo.getJob(jobId))) return { ok: false as const, error: JOB_GONE };
  if (text) await repo.addEvent(jobId, "note", text);
  refresh();
}

/** Takes what the button promised, not "the other way round": the star may have changed in another tab. */
export async function setStar(jobId: number, on: boolean) {
  await repo.updateJob(jobId, { starred: on ? 1 : 0 });
  refresh();
}

export async function deleteJob(jobId: number) {
  await repo.deleteJob(jobId);
  refresh();
  redirect("/jobs");
}

export async function addManualJob(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  const company = String(formData.get("company") ?? "").trim();
  if (!title || !company) return { ok: false as const, error: "Isi posisi dan perusahaannya dulu." };
  const url = fullLink(String(formData.get("url") ?? ""));
  // Only web links: the URL becomes a clickable "Open posting" link.
  if (url && !/^https?:\/\//i.test(url)) return { ok: false as const, error: "Link lokernya nggak kebaca. Contoh: https://perusahaan.com/karier/123" };
  const stage = String(formData.get("stage") || "new") as Stage;
  if (!STAGES.includes(stage)) return { ok: false as const, error: "Pilih tahap dari daftar." };
  const description = String(formData.get("description") ?? "").trim();
  const id = await repo.insertJob({
    source: "manual",
    external_id: `manual-${Date.now()}`,
    url: url || "",
    apply_type: "external",
    title,
    company,
    location: String(formData.get("location") ?? "").trim() || null,
    description_text: description || null,
    description_html: description ? description.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("") : null,
  });
  // Through the same door as every other move, or an application you already sent has no date and no follow-up.
  if (id && stage !== "new") await (stage === "applied" ? markSent(id) : changeStage(id, stage));
  if (id && formData.get("score") === "on" && (await getProfile()).cv) await repo.enqueueTask("score", { jobIds: [id] });
  refresh();
  if (id) redirect(`/jobs/${id}`);
  return { ok: false as const, error: "Lokernya nggak kesimpan. Coba lagi." };
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// --- Documents -------------------------------------------------------------

export async function saveDocument(docId: number, content: string) {
  const doc = await repo.getDocument(docId);
  if (!doc) return { ok: false as const, error: "Dokumennya nggak ketemu" };
  if (doc.kind === "cv") {
    try {
      const json = JSON.parse(content);
      (isCv2(json) ? cv2Schema : cvSchema).parse(json);
    } catch (e) {
      return { ok: false as const, error: `JSON CV-nya belum bener: ${(e as Error).message.slice(0, 300)}` };
    }
  }
  // The PDF still has the old text: nobody may download that one until the new PDF is there.
  await repo.updateDocument(docId, { content, ...(doc.kind !== "message" ? { pdf_path: null } : {}) });
  if (doc.kind !== "message") await repo.enqueueTask("render_cv", { docId });
  refresh();
  return { ok: true as const };
}

// --- Profile ---------------------------------------------------------------

export async function uploadCv(formData: FormData) {
  const file = formData.get("file");
  const text = String(formData.get("text") ?? "").trim();
  const link = String(formData.get("link") ?? "").trim();
  try {
    if (file instanceof File && file.size > 0) {
      const kind = cvSourceKind(file.name);
      if (file.size > 15_000_000) return { ok: false as const, error: "File-nya lebih dari 15 MB." };
      const bytes = Buffer.from(await file.arrayBuffer());
      if (kind === "pdf") {
        const dir = uploadDir(await currentOwnerId());
        fs.mkdirSync(dir, { recursive: true });
        const dest = path.join(dir, `master-cv-${randomUUID()}.pdf`);
        fs.writeFileSync(dest, bytes);
        await repo.enqueueTask("parse_cv", { pdfPath: dest });
      } else if (kind === "docx" || kind === "text") {
        const rawText = kind === "docx" ? docxText(bytes) : bytes.toString("utf8").trim();
        if (!rawText) return { ok: false as const, error: "File-nya nggak ada teksnya. Kalau hasil scan, pakai versi yang teksnya bisa disalin." };
        await repo.enqueueTask("parse_cv", { rawText });
      } else return { ok: false as const, error: "Pakai file PDF, Word .docx, atau .txt." };
    } else if (link) {
      // Only docs.google.com is fetched: fetchGoogleDocText rejects every other address.
      await repo.enqueueTask("parse_cv", { rawText: await fetchGoogleDocText(link) });
      // The same Doc is where new CVs go when the user keeps CVs in Google Docs.
      const tailoring = await getConfig("tailoring");
      if (!docHome(tailoring.cvDocUrl) && parseDocHome(link)) await setConfig("tailoring", { ...tailoring, cvDocUrl: docLink(parseDocHome(link)) });
    } else if (text) {
      await repo.enqueueTask("parse_cv", { rawText: text });
    } else {
      return { ok: false as const, error: "Pilih file, tempel link Google Docs, atau tempel isi CV lo dulu." };
    }
  } catch (e) {
    return { ok: false as const, error: (e as Error).message.slice(0, 400) };
  }
  refresh();
  return { ok: true as const };
}

/** Remember which Google Doc holds the CVs. TrackJob only links to it; the assistant opens it. */
export async function saveCvDocHome(link: string) {
  const home = parseDocHome(link);
  if (!home) return { ok: false as const, error: "Itu bukan link Google Docs. Buka dokumennya, lalu salin alamatnya dari browser." };
  await setConfig("tailoring", { ...(await getConfig("tailoring")), cvHome: "docs", cvDocUrl: docLink(home) });
  refresh();
  return { ok: true as const };
}

/** `seen`: when the CV in the editor was stored. A tab from before a new CV was read must not put the old one back. */
export async function saveMasterCv(json: string, seen: string | null | undefined) {
  try {
    const cv = cvSchema.parse(JSON.parse(json));
    const now = await getProfile();
    if (now.updatedAt !== (seen ?? null)) return { ok: false as const, error: "CV utama lo sudah diganti di tempat lain. Salin dulu ketikan lo, lalu muat ulang halamannya." };
    await setProfile({ cv, rawText: now.rawText });
    refresh();
    return { ok: true as const, version: (await getProfile()).updatedAt };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message.slice(0, 500) };
  }
}

/** Replace the master CV with the data behind the CV Google Doc, and fill blank applicant fields. */
export async function syncCvFromDocs() {
  try {
    const current = await getProfile();
    const cv = cvFromMasterData(await ownMasterData(), current.cv);
    // The old imported text no longer matches the Doc, so it is dropped rather than kept stale.
    await setProfile({ cv, rawText: "" });
    await setConfig("applicant", applicantFromCv(cv, await getConfig("applicant")));
    refresh();
    return { ok: true as const, summary: `${cv.experience.length} roles, ${cv.projects.length} projects, ${cv.skills.length} skill groups` };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message.slice(0, 500) };
  }
}

// --- Filters ---------------------------------------------------------------

/** Apply the current search filters to jobs still in "new". dryRun only counts. */
export async function refilterExisting(dryRun: boolean) {
  const res = await refilterJobs(dryRun);
  if (!dryRun) refresh();
  return res;
}

// --- Answer bank -----------------------------------------------------------

export async function fillAnswersFromProfile() {
  const n = await saveAnswerSeeds();
  refresh();
  return n;
}


export async function saveAnswer(formData: FormData) {
  const id = Number(formData.get("id") || 0) || undefined;
  const question = String(formData.get("question") ?? "").trim();
  const answer = String(formData.get("answer") ?? "").trim();
  if (!question) return { ok: false as const, error: "Tulis pertanyaannya dulu." };
  // Two rows for one question: a form could get either of them.
  const same = (await repo.listAnswers()).find((a) => a.id !== id && a.question.trim().toLowerCase() === question.toLowerCase());
  if (same) return { ok: false as const, error: "Pertanyaan ini sudah ada. Ubah jawaban yang itu aja." };
  await repo.upsertAnswer({ id, question, answer, tags: String(formData.get("tags") ?? "").trim() || undefined });
  refresh();
}

export async function removeAnswer(id: number) {
  await repo.deleteAnswer(id);
  refresh();
}

// --- People (networking small talk) ------------------------------------------

function contactFields(formData: FormData) {
  return {
    name: String(formData.get("name") ?? "").trim(),
    title: String(formData.get("title") ?? "").trim() || null,
    relation: asRelation(formData.get("relation")),
    linkedin_url: cleanProfileUrl(String(formData.get("linkedin_url") ?? "")),
    profile_text: String(formData.get("profile_text") ?? "").trim() || null,
  };
}

/** Why a person cannot be saved. A link that is no link was dropped without a word, and the dialog closed. */
function contactProblem(fields: ReturnType<typeof contactFields>, formData: FormData): string | null {
  if (!fields.name) return "Isi namanya dulu.";
  if (!fields.linkedin_url && String(formData.get("linkedin_url") ?? "").trim()) return "Link LinkedIn-nya belum bener. Contoh: linkedin.com/in/nama";
  return null;
}

export async function addContact(jobId: number, formData: FormData) {
  const fields = contactFields(formData);
  const error = contactProblem(fields, formData);
  if (error) return { ok: false as const, error };
  await repo.addContact({ job_id: jobId, ...fields });
  // A follow-up shows on Hari ini only when there is someone to write to: lib/turn.ts reads the job.
  const job = await repo.getJob(jobId);
  if (job && !job.contact_name && !job.contact_email) await repo.updateJob(jobId, { contact_name: fields.name });
  refresh();
}

export async function updateContactDetails(contactId: number, formData: FormData) {
  const fields = contactFields(formData);
  const error = contactProblem(fields, formData);
  if (error) return { ok: false as const, error };
  const before = await repo.getContact(contactId);
  // The drafts greet the old name, one click away from being copied.
  await repo.updateContact(contactId, { ...fields, ...(before && before.name !== fields.name ? { suggestions_json: null } : {}) });
  // The name that addContact put on the job goes along, or Info and Hari ini keep the old one, also after "Hapus orang ini".
  const job = before && before.name !== fields.name && (await repo.getJob(before.job_id));
  if (job && job.contact_name === before.name) await repo.updateJob(job.id, { contact_name: fields.name });
  refresh();
}

/** Log a message you sent or one they sent you. Old suggestions no longer fit, so they go. */
export async function logContactMessage(contactId: number, from: "me" | "them", text: string) {
  const contact = await repo.getContact(contactId);
  if (!contact || !text.trim()) return;
  const thread = appendMessage(readThread(contact), from, text);
  await repo.updateContact(contactId, { thread_json: JSON.stringify(thread), suggestions_json: null });
  refresh();
}

export async function undoContactMessage(contactId: number) {
  const contact = await repo.getContact(contactId);
  if (!contact) return;
  await repo.updateContact(contactId, { thread_json: JSON.stringify(readThread(contact).slice(0, -1)) });
  refresh();
}

export async function removeContact(contactId: number) {
  const contact = await repo.getContact(contactId);
  await repo.deleteContact(contactId);
  const job = contact && (await repo.getJob(contact.job_id));
  // Someone else is still there to write to: without a name the follow-up would leave Hari ini.
  if (job && !job.contact_email && job.contact_name === contact.name) await repo.updateJob(job.id, { contact_name: (await repo.listContacts(job.id))[0]?.name ?? null });
  refresh();
}

// --- Prep ------------------------------------------------------------------

export async function setChecklist(prepId: number, done: number[]) {
  await repo.setPrepChecklist(prepId, done);
  refresh();
}

// --- Onboarding --------------------------------------------------------------

/** Switch on every free job source and add the starter list of company career boards. */
export async function applyFreeSourcePreset() {
  try {
    const res = await applySourcePreset();
    refresh();
    return { ok: true as const, ...res };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

/** TrackJob runs on your own machine when its Supabase is local: only then may the app open a browser window on it. */
function runsLocally(): boolean {
  try {
    return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname);
  } catch {
    return false;
  }
}

export async function scraperLogins() {
  await currentOwnerId();
  return { local: runsLocally(), status: readSessionStatus() };
}

/**
 * Open the scraper's browser on the site's login page, on this machine. You sign
 * in there yourself; TrackJob never sees the password. Same as `pnpm signin <site>`.
 */
export async function startScraperSignIn(site: SessionSiteName) {
  const ownerId = await currentOwnerId();
  if (site !== "threads" && site !== "linkedin") return { ok: false as const, error: "Situsnya nggak dikenal." };
  if (!runsLocally() || !(await ownsThisComputer(ownerId))) return { ok: false as const, error: "Jendela login cuma bisa kebuka kalau TrackJob jalan di laptop lo sendiri." };
  try {
    const child = spawn("pnpm", ["-s", "signin", site], { cwd: process.cwd(), detached: true, stdio: "ignore", env: process.env });
    child.on("error", () => {});
    child.unref();
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}
