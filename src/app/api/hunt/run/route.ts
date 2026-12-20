import { getCurrentUser } from "@/lib/auth";
import { graphNodes } from "@/lib/hunt/catalog";
import { busyMessage } from "@/lib/hunt/lifecycle";
import type { HuntOptions } from "@/lib/hunt/run";
import { activeRun } from "@/lib/hunt/store";
import type { NodeId } from "@/lib/hunt/types";
import * as repo from "@/lib/repo";
import { getConfig } from "@/lib/settings";

interface RunBody {
  action?: string;
  node?: NodeId;
  options?: Partial<HuntOptions>;
  site?: string;
}

const ACTIONS = ["hunt", "source", "refilter", "enrich", "rate", "signin"];

/** Run buttons on the hunt graph. Enqueues a worker task; the worker takes the real lock. */
export async function POST(request: Request) {
  if (!(await getCurrentUser())) return Response.json({ error: "Authentication required" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as RunBody | null;
  if (!body || !body.action || !ACTIONS.includes(body.action)) return Response.json({ error: "Unknown action" }, { status: 400 });

  // Signing in opens a login window and scrapes nothing, so it may run beside a hunt.
  if (body.action !== "signin") {
    const run = await activeRun();
    if (run) {
      const error = busyMessage(run).replace(/ Not starting\.$/, "");
      return Response.json({ error, run }, { status: 409 });
    }
  }

  let taskId: number;
  switch (body.action) {
    case "hunt":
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
      if (body.site !== "threads" && body.site !== "linkedin") return Response.json({ error: "site must be threads or linkedin" }, { status: 400 });
      taskId = await repo.enqueueTask("signin", { site: body.site });
  }
  return Response.json({ taskId }, { status: 202 });
}
