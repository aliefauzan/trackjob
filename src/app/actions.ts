"use server";

import fs from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { ConfigKey } from "@/lib/config";
import { UPLOAD_DIR } from "@/lib/db";
import * as repo from "@/lib/repo";
import { getConfig, getProfile, setConfig, setProfile } from "@/lib/settings";
import { changeStage } from "@/lib/stage-hooks";
import { cvSchema, STAGES, type JobRow, type Stage, type TaskType } from "@/lib/types";

// TrackJob runs on your own machine for a single user, so there's no auth layer here.
// Don't expose the dev server to a network you don't control.

const refresh = () => revalidatePath("/", "layout");

// --- Config ----------------------------------------------------------------

export async function saveConfig(key: ConfigKey, value: unknown) {
  try {
    setConfig(key, value);
    refresh();
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

// --- Tasks -----------------------------------------------------------------

export async function runTask(type: TaskType, payload: Record<string, unknown> = {}) {
  if (type === "apply") {
    const limit = getConfig("automation").dailyApplyLimit;
    if (repo.countAppliesToday() >= limit) {
      return { ok: false as const, error: `Daily apply limit (${limit}) reached. Change it in Settings → Automation.` };
    }
  }
  if (["tailor", "score", "prep", "message", "pipeline"].includes(type) && !getProfile().cv) {
    return { ok: false as const, error: "Add your master CV on the Profile page first." };
  }
  const id = repo.enqueueTask(type, payload);
  refresh();
  return { ok: true as const, taskId: id };
}

export async function cancelTask(id: number) {
  repo.cancelTask(id);
  refresh();
}

// --- Jobs ------------------------------------------------------------------

export async function setJobStage(jobId: number, stage: Stage, message?: string) {
  if (!STAGES.includes(stage)) throw new Error("Invalid stage");
  changeStage(jobId, stage, message);
  refresh();
}

const EDITABLE_JOB_FIELDS = [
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
    // datetime-local inputs are local time; store as ISO (UTC).
    if ((f === "interview_at" || f === "next_action_at") && v) v = new Date(v).toISOString();
    (patch as Record<string, string | null>)[f] = v || null;
  }
  const before = repo.getJob(jobId);
  repo.updateJob(jobId, patch);
  if (patch.interview_at && patch.interview_at !== before?.interview_at) {
    repo.addEvent(jobId, "interview", `Interview scheduled for ${new Date(patch.interview_at).toLocaleString()}`);
  }
  refresh();
}

export async function addNote(jobId: number, formData: FormData) {
  const text = String(formData.get("note") ?? "").trim();
  if (text) repo.addEvent(jobId, "note", text);
  refresh();
}

export async function toggleStar(jobId: number) {
  const job = repo.getJob(jobId);
  if (job) repo.updateJob(jobId, { starred: job.starred ? 0 : 1 });
  refresh();
}

export async function deleteJob(jobId: number) {
  repo.deleteJob(jobId);
  refresh();
  redirect("/jobs");
}

export async function addManualJob(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  const company = String(formData.get("company") ?? "").trim();
  if (!title || !company) throw new Error("Title and company are required");
  const url = String(formData.get("url") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const id = repo.insertJob({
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
  if (id && formData.get("score") === "on" && getProfile().cv) repo.enqueueTask("score", { jobIds: [id] });
  refresh();
  if (id) redirect(`/jobs/${id}`);
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// --- Documents -------------------------------------------------------------

export async function saveDocument(docId: number, content: string) {
  const doc = repo.getDocument(docId);
  if (!doc) return { ok: false as const, error: "Document not found" };
  if (doc.kind === "cv") {
    try {
      cvSchema.parse(JSON.parse(content));
    } catch (e) {
      return { ok: false as const, error: `Invalid CV JSON: ${(e as Error).message.slice(0, 300)}` };
    }
  }
  repo.updateDocument(docId, { content });
  if (doc.kind !== "message") repo.enqueueTask("render_cv", { docId });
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
    repo.enqueueTask("parse_cv", { pdfPath: dest });
  } else if (text) {
    repo.enqueueTask("parse_cv", { rawText: text });
  } else {
    return { ok: false as const, error: "Choose a PDF or paste your CV text." };
  }
  refresh();
  return { ok: true as const };
}

export async function saveMasterCv(json: string) {
  try {
    const cv = cvSchema.parse(JSON.parse(json));
    setProfile({ cv, rawText: getProfile().rawText });
    refresh();
    return { ok: true as const };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message.slice(0, 500) };
  }
}

// --- Answer bank -----------------------------------------------------------

export async function saveAnswer(formData: FormData) {
  const id = Number(formData.get("id") || 0) || undefined;
  const question = String(formData.get("question") ?? "").trim();
  const answer = String(formData.get("answer") ?? "").trim();
  if (!question) return;
  repo.upsertAnswer({ id, question, answer, tags: String(formData.get("tags") ?? "").trim() || undefined });
  refresh();
}

export async function removeAnswer(id: number) {
  repo.deleteAnswer(id);
  refresh();
}

// --- Prep ------------------------------------------------------------------

export async function setChecklist(prepId: number, done: number[]) {
  repo.setPrepChecklist(prepId, done);
  refresh();
}
