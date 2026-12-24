import { fileHref } from "@/lib/cv/files";
import { EXTENSION_JOB_STAGES, guardExtension } from "@/lib/extension";
import * as repo from "@/lib/repo";
import { getConfig } from "@/lib/settings";

/** Everything the extension needs up front: who you are and the jobs it can attach PDFs for. */
export async function GET(req: Request) {
  const denied = await guardExtension(req);
  if (denied) return denied;

  const [applicant, found] = await Promise.all([
    getConfig("applicant"),
    repo.listJobs({ stages: EXTENSION_JOB_STAGES, sort: "recent", limit: 1000 }),
  ]);
  // The ones you are about to send come first, both in the picker and when a page could be two jobs.
  const jobs = found.sort((a, b) => EXTENSION_JOB_STAGES.indexOf(a.stage) - EXTENSION_JOB_STAGES.indexOf(b.stage));
  const pdfs = await repo.latestPdfs(jobs.map((job) => job.id));
  const pdfFor = (jobId: number, kind: "cv" | "cover_letter") =>
    fileHref(pdfs.find((doc) => doc.job_id === jobId && doc.kind === kind)?.pdf_path);

  return Response.json({
    applicant: { fullName: applicant.fullName, email: applicant.email },
    jobs: jobs.map((job) => ({
      id: job.id,
      title: job.title,
      company: job.company,
      url: job.url,
      stage: job.stage,
      cvPdf: pdfFor(job.id, "cv"),
      coverLetterPdf: pdfFor(job.id, "cover_letter"),
    })),
  }, { headers: { "Cache-Control": "no-store" } });
}
