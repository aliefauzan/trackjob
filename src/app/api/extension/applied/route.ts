import { appliedRequestSchema, guardExtension, PRE_APPLY_STAGES } from "@/lib/extension";
import { getJob } from "@/lib/repo";
import { changeStage } from "@/lib/stage-hooks";

/** "Mark as applied" from the extension popup, after you clicked Submit yourself. */
export async function POST(req: Request) {
  const denied = await guardExtension(req);
  if (denied) return denied;

  const parsed = appliedRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Expected { jobId: number }." }, { status: 400 });

  const job = await getJob(parsed.data.jobId);
  if (!job) return Response.json({ error: "Job not found." }, { status: 404 });
  if (!PRE_APPLY_STAGES.includes(job.stage)) return Response.json({ stage: job.stage });

  await changeStage(job.id, "applied", "Marked applied from the browser extension");
  return Response.json({ stage: "applied" });
}
