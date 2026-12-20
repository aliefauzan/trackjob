import { getCurrentUser } from "@/lib/auth";
import { activeRun, requestStop } from "@/lib/hunt/store";

export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) return Response.json({ error: "Authentication required" }, { status: 401 });
  const id = Number((await ctx.params).id);
  const run = await activeRun();
  if (!run || run.id !== id) return Response.json({ error: "Run is not active" }, { status: 404 });
  await requestStop(id);
  return Response.json({ ok: true }, { status: 202 });
}
