import { getCurrentUser } from "@/lib/auth";
import { isDbId } from "@/lib/db-id";
import { isRunDead } from "@/lib/hunt/state";
import { getRun, listEvents } from "@/lib/hunt/store";

export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) return Response.json({ error: "Authentication required" }, { status: 401 });
  const id = Number((await ctx.params).id);
  if (!Number.isInteger(id) || id < 1) return Response.json({ error: "Bad run id" }, { status: 400 });
  const run = await getRun(id);
  if (!run) return Response.json({ error: "Run not found" }, { status: 404 });
  const after = Number(new URL(request.url).searchParams.get("after"));
  const events = await listEvents(id, isDbId(after) ? after : 0, 1000);
  return Response.json({ run, events, dead: run.status === "running" && isRunDead(run.last_event_at, new Date()) });
}
