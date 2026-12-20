import { getCurrentUser } from "@/lib/auth";
import { graphNodes } from "@/lib/hunt/catalog";
import { activeRun, listRuns } from "@/lib/hunt/store";
import { getConfig } from "@/lib/settings";

/** Polled by the hunt graph: the active run, recent runs, and the nodes to draw. */
export async function GET() {
  if (!(await getCurrentUser())) return Response.json({ error: "Authentication required" }, { status: 401 });
  const [active, runs, cfg] = await Promise.all([activeRun(), listRuns(20), getConfig("search")]);
  return Response.json({ active, runs, nodes: graphNodes(cfg, active?.kind ?? "hunt") });
}
