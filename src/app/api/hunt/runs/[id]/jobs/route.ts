import { getCurrentUser } from "@/lib/auth";
import { getRun, listRunJobs } from "@/lib/hunt/store";

/** Titles, scores and stages of a run's jobs, read live, for the node job lists on the hunt graph. */
export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) return Response.json({ error: "Authentication required" }, { status: 401 });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id < 1) return Response.json({ error: "Bad run id" }, { status: 400 });
  if (!(await getRun(id))) return Response.json({ error: "Run not found" }, { status: 404 });
  return Response.json({ jobs: await listRunJobs(id) });
}
