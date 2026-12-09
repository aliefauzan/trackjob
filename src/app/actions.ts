"use server";

import fs from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { llmConfigSchema, type ConfigKey } from "@/lib/config";
import { UPLOAD_DIR } from "@/lib/db";
import * as repo from "@/lib/repo";
import {
  getConfig,
  getProfile,
  hasLlmApiKey,
  setConfig,
  setLlmApiKey,
  setProfile,
} from "@/lib/settings";
import { changeStage } from "@/lib/stage-hooks";
import { cv2Schema, isCv2 } from "@/lib/cv/cv2";
import { applicantFromCv, cvFromMasterData, loadMasterData, normalizeCvDocUrl } from "@/lib/cv/master-docs";
import { cvSchema, STAGES, type JobRow, type Stage, type TaskType } from "@/lib/types";
import { refilterJobs } from "@/lib/filters";
import { saveAnswerSeeds } from "@/lib/answer-seeds";
import { findTelegramChatId, sendTelegram } from "@/lib/notify";
import { appendMessage, asRelation, cleanProfileUrl, readThread } from "@/lib/outreach";
import { runLightweight } from "@/lib/llm/lightweight";
import { runWriting } from "@/lib/llm/writing";

const refresh = () => revalidatePath("/", "layout");

// --- Config ----------------------------------------------------------------

export async function saveConfig(key: ConfigKey, value: unknown) {
  try {
    await setConfig(key, value);
    refresh();
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function saveLlmConfig(
  value: unknown,
  apiKey: string,
  removeApiKey: boolean,
) {
  try {
    const parsed = llmConfigSchema.parse(value);
    const keyWillExist = apiKey.trim().length > 0 || (!removeApiKey && await hasLlmApiKey());
    if (
      (parsed.lightweightProvider === "openai_compatible" || parsed.writingProvider === "openai_compatible") &&
      !keyWillExist
    ) {
      return { ok: false as const, error: "API key wajib diisi saat provider API dipilih." };
    }
    await setConfig("llm", parsed);
    if (removeApiKey) await setLlmApiKey("");
    else if (apiKey.trim()) await setLlmApiKey(apiKey);
    refresh();
    return { ok: true as const, apiKeyConfigured: await hasLlmApiKey() };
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
    const model = llm.lightweightProvider === "claude" ? llm.scoringModel : llm.lightweightApiModel;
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
    const model = llm.writingProvider === "claude" ? llm.writingModel : llm.writingApiModel;
    return { ok: true as const, message: `${model}: ${result.message}` };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

// --- Tasks -----------------------------------------------------------------

export async function runTask(type: TaskType, payload: Record<string, unknown> = {}) {
  if (type === "apply") {
    const limit = (await getConfig("automation")).dailyApplyLimit;
    if (await repo.countAppliesToday() >= limit) {
      return { ok: false as const, error: `Daily apply limit (${limit}) reached. Change it in Settings → Automation.` };
    }
  }
  if (["tailor", "score", "prep", "message", "outreach", "pipeline"].includes(type) && !(await getProfile()).cv) {
    return { ok: false as const, error: "Add your master CV on the Profile page first." };
  }
  const id = await repo.enqueueTask(type, payload);
  refresh();
  return { ok: true as const, taskId: id };
}

/** Queue the assistant for every Easy Apply job in the Approval Queue, up to today's limit. They run one after another. */
export async function applyAllEasyApply() {
  const limit = (await getConfig("automation")).dailyApplyLimit;
  const left = limit - await repo.countAppliesToday();
  if (left <= 0) return { ok: false as const, error: `Daily apply limit (${limit}) reached.` };
  const ready = await repo.listJobs({ stages: ["ready"], sort: "score" });
  const candidates = await Promise.all(ready.map(async (job) => ({ job, tasks: await repo.activeTasksForJob(job.id) })));
  const jobs = candidates
    .filter(({ job, tasks }) => job.apply_type === "easy_apply" && !tasks.some((task) => task.type === "apply"))
    .map(({ job }) => job)
    .slice(0, left);
  await Promise.all(jobs.map((job) => repo.enqueueTask("apply", { jobId: job.id })));
  refresh();
  return { ok: true as const, queued: jobs.length };
}

export async function cancelTask(id: number) {
  await repo.cancelTask(id);
  refresh();
}

// --- Jobs ------------------------------------------------------------------

export async function setJobStage(jobId: number, stage: Stage, message?: string) {
  if (!STAGES.includes(stage)) throw new Error("Invalid stage");
  await changeStage(jobId, stage, message);
  refresh();
}

const EDITABLE_JOB_FIELDS = [
  "url",
  "salary",
  "notes",
  "interview_at",
  "next_action_at",
  "next_action_note",
  "contact_name",
  "contact_email",
  "salary_offer",
] as const;

export async function updateJobDetails(jobId: number, formData: FormData) {
  const patch: Partial<JobRow> = {};
  for (const f of EDITABLE_JOB_FIELDS) {
    if (!formData.has(f)) continue;
    let v = String(formData.get(f) ?? "").trim();
    // Only http(s) links may be stored as the apply link (it is rendered as an href).
    if (f === "url" && (!v || !/^https?:\/\//i.test(v))) continue;
    // datetime-local inputs are local time; store as ISO (UTC).
    if ((f === "interview_at" || f === "next_action_at") && v) v = new Date(v).toISOString();
    (patch as Record<string, string | null>)[f] = v || null;
  }
  const before = await repo.getJob(jobId);
  await repo.updateJob(jobId, patch);
  if (patch.interview_at && patch.interview_at !== before?.interview_at) {
    await repo.addEvent(jobId, "interview", `Interview scheduled for ${new Date(patch.interview_at).toLocaleString()}`);
  }
  refresh();
}

/** Link the CV that was actually sent (a tab in the CV Google Doc) to a job. Empty clears it. */
export async function setCvDoc(jobId: number, formData: FormData) {
  const raw = String(formData.get("cv_doc_url") ?? "").trim();
  const label = String(formData.get("cv_doc_label") ?? "").trim().slice(0, 120) || null;
  if (!raw) {
    await repo.updateJob(jobId, { cv_doc_url: null, cv_doc_label: null });
    refresh();
    return { ok: true as const };
  }
  const url = normalizeCvDocUrl(raw);
  if (!url) return { ok: false as const, error: "Paste a Google Docs link or a tab id like t.ur9lqrsawbby." };
  const before = await repo.getJob(jobId);
  await repo.updateJob(jobId, { cv_doc_url: url, cv_doc_label: label });
  if (before?.cv_doc_url !== url) await repo.addEvent(jobId, "system", `CV linked: ${label ?? url}`);
  refresh();
  return { ok: true as const };
}

export async function addNote(jobId: number, formData: FormData) {
  const text = String(formData.get("note") ?? "").trim();
  if (text) await repo.addEvent(jobId, "note", text);
  refresh();
}

export async function toggleStar(jobId: number) {
  const job = await repo.getJob(jobId);
  if (job) await repo.updateJob(jobId, { starred: job.starred ? 0 : 1 });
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
  if (!title || !company) throw new Error("Title and company are required");
  const url = String(formData.get("url") ?? "").trim();
  // Only web links: the URL becomes a clickable "Open posting" link.
  if (url && !/^https?:\/\//i.test(url)) throw new Error("The job link must start with http:// or https://");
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
    stage: (String(formData.get("stage") ?? "new") as Stage) || "new",
  });
  if (id && formData.get("score") === "on" && (await getProfile()).cv) await repo.enqueueTask("score", { jobIds: [id] });
  refresh();
  if (id) redirect(`/jobs/${id}`);
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// --- Documents -------------------------------------------------------------

export async function saveDocument(docId: number, content: string) {
  const doc = await repo.getDocument(docId);
  if (!doc) return { ok: false as const, error: "Document not found" };
  if (doc.kind === "cv") {
    try {
      const json = JSON.parse(content);
      (isCv2(json) ? cv2Schema : cvSchema).parse(json);
    } catch (e) {
      return { ok: false as const, error: `Invalid CV JSON: ${(e as Error).message.slice(0, 300)}` };
    }
  }
  await repo.updateDocument(docId, { content });
  if (doc.kind !== "message") await repo.enqueueTask("render_cv", { docId });
  refresh();
  return { ok: true as const };
}

// --- Profile ---------------------------------------------------------------

export async function uploadCv(formData: FormData) {
  const file = formData.get("file");
  const text = String(formData.get("text") ?? "").trim();
  if (file instanceof File && file.size > 0) {
    if (!/\.pdf$/i.test(file.name)) return { ok: false as const, error: "Upload a PDF file." };
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const dest = path.join(UPLOAD_DIR, `master-cv-${Date.now()}.pdf`);
    fs.writeFileSync(dest, Buffer.from(await file.arrayBuffer()));
    await repo.enqueueTask("parse_cv", { pdfPath: dest });
  } else if (text) {
    await repo.enqueueTask("parse_cv", { rawText: text });
  } else {
    return { ok: false as const, error: "Choose a PDF or paste your CV text." };
  }
  refresh();
  return { ok: true as const };
}

export async function saveMasterCv(json: string) {
  try {
    const cv = cvSchema.parse(JSON.parse(json));
    await setProfile({ cv, rawText: (await getProfile()).rawText });
    refresh();
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message.slice(0, 500) };
  }
}

/** Replace the master CV with the data behind the CV Google Doc, and fill blank applicant fields. */
export async function syncCvFromDocs() {
  try {
    const current = await getProfile();
    const cv = cvFromMasterData(loadMasterData(), current.cv);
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

// --- Notifications ---------------------------------------------------------

export async function testTelegram() {
  try {
    await sendTelegram("TrackJob: notifications work ✅");
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

export async function lookupTelegramChatId(token: string) {
  try {
    const id = await findTelegramChatId(token.trim());
    return id ? { ok: true as const, chatId: id } : { ok: false as const, error: "No messages yet. Send /start to your bot, then try again." };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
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
  if (!question) return;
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

export async function addContact(jobId: number, formData: FormData) {
  const fields = contactFields(formData);
  if (!fields.name) return;
  await repo.addContact({ job_id: jobId, ...fields });
  refresh();
}

export async function updateContactDetails(contactId: number, formData: FormData) {
  const fields = contactFields(formData);
  if (!fields.name) return;
  await repo.updateContact(contactId, fields);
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
  await repo.deleteContact(contactId);
  refresh();
}

// --- Prep ------------------------------------------------------------------

export async function setChecklist(prepId: number, done: number[]) {
  await repo.setPrepChecklist(prepId, done);
  refresh();
}
