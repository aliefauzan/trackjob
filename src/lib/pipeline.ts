import fs from "node:fs";
import { extractText, getDocumentProxy } from "unpdf";
import type { SearchConfig } from "./config";
import { cvFileName, htmlToPdf } from "./cv/pdf";
import { renderCoverLetterHtml, renderCvHtml } from "./cv/render";
import { buildPrepPack, parseCv, scoreJob, tailorForJob, writeMessage, type MessageKind } from "./llm/prompts";
import * as repo from "./repo";
import { fetchDetail, politeDelay, RateLimitedError, searchPage } from "./scraper/linkedin";
import { getConfig, getProfile, setProfile, safeJson } from "./settings";
import { cvSchema, type Cv, type JobRow } from "./types";
import { runApplyAssistant } from "./apply/linkedin";

type Progress = (msg: string) => void;

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

function containsWord(haystack: string, needle: string) {
  const n = needle.trim();
  if (!n) return false;
  const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, "iu").test(haystack);
}

export function filterReason(job: { title: string; company: string; description_text?: string | null }, cfg: SearchConfig): string | null {
  const t = cfg.excludeTitleKeywords.find((k) => containsWord(job.title, k));
  if (t) return `title contains "${t}"`;
  const c = cfg.excludeCompanies.find((k) => job.company.toLowerCase().includes(k.trim().toLowerCase()) && k.trim());
  if (c) return `excluded company "${c}"`;
  const desc = job.description_text ?? "";
  const d = cfg.excludeDescriptionKeywords.find((k) => containsWord(desc, k));
  if (d) return `description contains "${d}"`;
  if (cfg.requireAnyKeywords.length && !cfg.requireAnyKeywords.some((k) => containsWord(`${job.title}\n${desc}`, k))) {
    return `none of the required keywords found`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Scrape
// ---------------------------------------------------------------------------

export async function scrape(progress: Progress) {
  const cfg = getConfig("search");
  const { requestDelayMs } = getConfig("automation");
  const stats = { seen: 0, inserted: 0, filtered: 0, duplicates: 0, errors: 0 };
  const queries = cfg.queries.filter((q) => q.enabled);
  if (!queries.length) throw new Error("No enabled search queries. Add one in Settings.");

  for (const q of queries) {
    for (let page = 0; page < cfg.maxPagesPerQuery; page++) {
      progress(`"${q.keywords}" in ${q.location} — page ${page + 1}/${cfg.maxPagesPerQuery}`);
      let cards;
      try {
        cards = await searchPage(q.keywords, q.location, cfg, page);
      } catch (e) {
        if (e instanceof RateLimitedError) throw e;
        stats.errors++;
        break;
      }
      if (!cards.length) break;

      for (const card of cards) {
        stats.seen++;
        if (repo.jobExists("linkedin", card.externalId)) continue;
        if (repo.findDuplicate(card.company, card.title)) {
          stats.duplicates++;
          continue;
        }
        // Cheap title/company filter before spending a request on the detail page.
        const early = filterReason({ title: card.title, company: card.company }, { ...cfg, requireAnyKeywords: [], excludeDescriptionKeywords: [] });
        let detail = null;
        if (!early) {
          await politeDelay(requestDelayMs);
          try {
            detail = await fetchDetail(card.externalId);
          } catch (e) {
            if (e instanceof RateLimitedError) throw e;
            stats.errors++;
          }
        }
        const job = {
          source: "linkedin",
          external_id: card.externalId,
          url: card.url,
          apply_type: detail?.applyType ?? "unknown",
          title: detail?.title || card.title,
          company: detail?.company || card.company,
          company_url: detail?.companyUrl ?? card.companyUrl,
          company_logo: card.companyLogo,
          location: detail?.location ?? card.location,
          employment_type: detail?.employmentType ?? null,
          seniority: detail?.seniority ?? null,
          industries: detail?.industries ?? null,
          job_function: detail?.jobFunction ?? null,
          description_html: detail?.descriptionHtml ?? null,
          description_text: detail?.descriptionText ?? null,
          posted_at: card.postedAt,
          applicants: detail?.applicants ?? null,
          salary: card.salary,
          search_query: `${q.keywords} @ ${q.location}`,
        };
        const reason = early ?? filterReason(job, cfg);
        const id = repo.insertJob({ ...job, filter_reason: reason });
        if (id && reason) stats.filtered++;
        else if (id) stats.inserted++;
      }
      await politeDelay(requestDelayMs);
    }
  }
  return stats;
}

// ---------------------------------------------------------------------------
// Score
// ---------------------------------------------------------------------------

function requireCv(): Cv {
  const { cv } = getProfile();
  if (!cv) throw new Error("No master CV yet. Add your CV on the Profile page first.");
  return cv;
}

export async function scoreJobs(progress: Progress, jobIds?: number[]) {
  const cv = requireCv();
  const { shortlistMinScore } = getConfig("automation");
  const jobs = jobIds?.length
    ? jobIds.map((id) => repo.getJob(id)).filter((j): j is JobRow => !!j)
    : repo.listJobs({ stages: ["new"], unscoredOnly: true, sort: "recent", limit: 200 });

  let done = 0;
  let failed = 0;
  const queue = [...jobs];
  const workers = Array.from({ length: 3 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      try {
        const match = await scoreJob(job, cv);
        repo.saveMatch(job.id, match);
        const fresh = repo.getJob(job.id)!;
        if (fresh.stage === "new" && match.score >= shortlistMinScore) {
          repo.setStage(job.id, "shortlisted", `Match score ${match.score}`);
        }
      } catch (e) {
        failed++;
        repo.addEvent(job.id, "system", `Scoring failed: ${(e as Error).message.slice(0, 300)}`);
      }
      progress(`Scored ${++done}/${jobs.length}`);
    }
  });
  await Promise.all(workers);
  return { scored: done - failed, failed };
}

// ---------------------------------------------------------------------------
// Tailor CV + cover letter
// ---------------------------------------------------------------------------

export async function tailor(jobId: number, progress: Progress) {
  const cv = requireCv();
  const job = repo.getJob(jobId);
  if (!job) throw new Error(`Job ${jobId} not found`);
  let match = repo.getMatch(job);
  if (!match) {
    progress("Scoring first…");
    match = await scoreJob(job, cv);
    repo.saveMatch(job.id, match);
  }
  progress("Tailoring CV and writing cover letter…");
  const result = await tailorForJob(job, cv, match);
  const cvDocId = repo.addDocument({
    job_id: jobId,
    kind: "cv",
    title: `CV for ${job.company}`,
    content: JSON.stringify(result.cv),
    changes_json: JSON.stringify(result.changes),
  });
  const clDocId = repo.addDocument({ job_id: jobId, kind: "cover_letter", title: `Cover letter for ${job.company}`, content: result.coverLetter });
  progress("Rendering PDFs…");
  await renderDocument(cvDocId);
  await renderDocument(clDocId);
  if (["new", "shortlisted"].includes(job.stage)) repo.setStage(jobId, "ready", "Tailored CV + cover letter generated");
  repo.addEvent(jobId, "system", `Tailored documents generated (${result.changes.length} changes)`);
  return { cvDocId, clDocId };
}

export async function renderDocument(docId: number) {
  const doc = repo.getDocument(docId);
  if (!doc) throw new Error(`Document ${docId} not found`);
  const job = repo.getJob(doc.job_id)!;
  const lang = repo.getMatch(job)?.language === "id" && getConfig("llm").documentLanguage !== "en" ? "id" : "en";
  const name = getConfig("applicant").fullName || getProfile().cv?.name || "Candidate";
  let html: string;
  let file: string;
  if (doc.kind === "cv") {
    const cv = cvSchema.parse(safeJson(doc.content));
    html = renderCvHtml(cv, getConfig("llm").documentLanguage === "id" ? "id" : lang);
    file = cvFileName(cv.name || name, job.company, job.id, "CV");
  } else {
    html = renderCoverLetterHtml(doc.content, name);
    file = cvFileName(name, job.company, job.id, "Cover_Letter");
  }
  const pdf = await htmlToPdf(html, file);
  repo.updateDocument(docId, { pdf_path: pdf });
  return pdf;
}

// ---------------------------------------------------------------------------
// Full scheduled pipeline
// ---------------------------------------------------------------------------

export async function runPipeline(progress: Progress) {
  const auto = getConfig("automation");
  const scraped = await scrape(progress);
  let scored = { scored: 0, failed: 0 };
  const tailored: number[] = [];
  if (auto.autoScore && getProfile().cv) {
    scored = await scoreJobs(progress);
    const candidates = repo
      .listJobs({ stages: ["shortlisted"], minScore: auto.autoTailorMinScore, sort: "score", limit: 50 })
      .filter((j) => !repo.latestDocument(j.id, "cv"))
      .slice(0, auto.maxTailorPerRun);
    for (const j of candidates) {
      try {
        await tailor(j.id, (m) => progress(`[${j.company}] ${m}`));
        tailored.push(j.id);
      } catch (e) {
        repo.addEvent(j.id, "system", `Tailoring failed: ${(e as Error).message.slice(0, 300)}`);
      }
    }
  }
  return { scraped, scored, tailored: tailored.length };
}

// ---------------------------------------------------------------------------
// Interview prep
// ---------------------------------------------------------------------------

export async function prep(jobId: number, stage: string | undefined, progress: Progress) {
  const cv = requireCv();
  const job = repo.getJob(jobId);
  if (!job) throw new Error(`Job ${jobId} not found`);
  progress(`Researching ${job.company} and building your prep pack (takes a few minutes)…`);
  const pack = await buildPrepPack(job, cv, stage ?? job.stage, repo.getMatch(job));
  const id = repo.addPrep(jobId, stage ?? job.stage, pack);
  repo.addEvent(jobId, "system", "Interview prep pack ready");
  return { prepId: id };
}

// ---------------------------------------------------------------------------
// Apply assistant
// ---------------------------------------------------------------------------

export async function apply(jobId: number, progress: Progress) {
  const job = repo.getJob(jobId);
  if (!job) throw new Error(`Job ${jobId} not found`);
  const cvDoc = repo.latestDocument(jobId, "cv");
  const clDoc = repo.latestDocument(jobId, "cover_letter");
  const outcome = await runApplyAssistant(
    job,
    { cvPdf: cvDoc?.pdf_path ?? null, coverLetterPdf: clDoc?.pdf_path ?? null },
    progress,
  );
  if (outcome.status === "submitted") {
    repo.setStage(jobId, "applied", "Submitted via LinkedIn Easy Apply");
  } else {
    repo.addEvent(jobId, "system", `Apply assistant: ${outcome.message}`);
  }
  if (outcome.unknownQuestions.length) {
    repo.addEvent(jobId, "system", `New screening questions saved to Answer Bank: ${[...new Set(outcome.unknownQuestions)].join(" | ").slice(0, 600)}`);
  }
  return outcome;
}

// ---------------------------------------------------------------------------
// Profile import
// ---------------------------------------------------------------------------

export async function importCv(payload: { rawText?: string; pdfPath?: string }, progress: Progress) {
  let text = payload.rawText ?? "";
  if (payload.pdfPath) {
    progress("Extracting text from PDF…");
    const buf = new Uint8Array(fs.readFileSync(payload.pdfPath));
    const pdf = await getDocumentProxy(buf);
    const { text: pages } = await extractText(pdf, { mergePages: true });
    text = String(pages);
  }
  if (!text.trim()) throw new Error("CV text is empty.");
  progress("Structuring your CV with Claude…");
  const cv = await parseCv(text);
  setProfile({ cv, rawText: text });
  return { name: cv.name, experience: cv.experience.length };
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

export async function message(jobId: number, kind: MessageKind, context: string) {
  const cv = requireCv();
  const job = repo.getJob(jobId);
  if (!job) throw new Error(`Job ${jobId} not found`);
  const msg = await writeMessage(job, cv, kind, context, repo.getMatch(job));
  const id = repo.addDocument({
    job_id: jobId,
    kind: "message",
    title: `${kind.replace("_", " ")}${msg.subject ? `: ${msg.subject}` : ""}`,
    content: msg.subject ? `Subject: ${msg.subject}\n\n${msg.body}` : msg.body,
  });
  return { docId: id };
}
