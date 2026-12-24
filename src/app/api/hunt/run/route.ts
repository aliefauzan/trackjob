import { getCurrentUser } from "@/lib/auth";
import { graphNodes, hasKeywords } from "@/lib/hunt/catalog";
import { busyMessage } from "@/lib/hunt/lifecycle";
import { huntOptionsSchema } from "@/lib/hunt/options";
import { activeRun, pendingHuntTask } from "@/lib/hunt/store";
import type { NodeId } from "@/lib/hunt/types";
import { z } from "zod";
import * as repo from "@/lib/repo";
import { getConfig } from "@/lib/settings";
import { NOT_YOURS, ownsThisComputer } from "@/lib/this-computer";

const NODE_IDS = [
  "start", "linkedin_guest", "linkedin_login", "remote", "kalibrr", "jobstreet", "glints", "web", "threads", "threads_login",
  "ats", "boards", "gigs", "firecrawl", "refilter", "enrich", "rate", "shortlist", "expire", "tailor_notify",
] as const satisfies readonly NodeId[];

const bodySchema = z
  .object({
    action: z.enum(["hunt", "source", "refilter", "enrich", "rate", "signin"]),
    node: z.enum(NODE_IDS).optional(),
    options: huntOptionsSchema.optional(),
    site: z.enum(["threads", "linkedin"]).optional(),
  })
  .strict();

/** Run buttons on the hunt graph. Enqueues a worker task; the worker takes the real lock. */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Authentication required" }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0]?.message ?? "Bad request" }, { status: 400 });
  const body = parsed.data;

  // Signing in opens a login window and scrapes nothing, so it may run beside a hunt.
  if (body.action !== "signin") {
    const run = await activeRun();
    if (run) {
      const error = busyMessage(run).replace(/ Not starting\.$/, "");
      return Response.json({ error, run }, { status: 409 });
    }
    // A Run pressed twice (two tabs, a slow tunnel) must start one hunt, not two back to back.
    const task = await pendingHuntTask();
    if (task) return Response.json({ error: `A hunt is queued (task #${task.id}) — waiting for the worker.`, task }, { status: 409 });
  }

  let taskId: number;
  switch (body.action) {
    case "hunt":
      if (!hasKeywords(await getConfig("search"))) return Response.json({ error: "No search keywords", reason: "keywords" }, { status: 400 });
      taskId = await repo.enqueueTask("hunt", { options: body.options });
      break;
    case "source": {
      const cfg = await getConfig("search");
      const def = graphNodes(cfg, "hunt").find((n) => n.id === body.node);
      if (!def || !def.runnable) return Response.json({ error: `${body.node ?? "node"} cannot be run on its own` }, { status: 400 });
      taskId = await repo.enqueueTask("hunt_source", { node: body.node, within: body.options?.within });
      break;
    }
    case "refilter":
      taskId = await repo.enqueueTask("refilter", {});
      break;
    case "enrich":
      taskId = await repo.enqueueTask("enrich", {});
      break;
    case "rate":
      taskId = await repo.enqueueTask("score", { huntRun: true });
      break;
    default:
      if (!body.site) return Response.json({ error: "site must be threads or linkedin" }, { status: 400 });
      if (!(await ownsThisComputer(user.id))) return Response.json({ error: NOT_YOURS }, { status: 403 });
      taskId = await repo.enqueueTask("signin", { site: body.site });
  }
  return Response.json({ taskId }, { status: 202 });
}
