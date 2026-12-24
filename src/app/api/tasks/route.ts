import * as repo from "@/lib/repo";

/** Polled by the TaskWatcher in the sidebar. */
export async function GET() {
  const tasks = await repo.listTasks(100);
  const active = tasks.filter((task) => task.status === "queued" || task.status === "running").sort((a, b) => a.id - b.id);
  // Tasks run in parallel and finish out of order: send every recent finished one, not just the newest id.
  const recent = tasks
    .filter((task) => task.status === "done" || task.status === "failed")
    .slice(0, 20)
    .map(({ id, type, status, error }) => ({ id, type, status, error }));
  // A failure card is out of date once the same work was started again. A newer rating covers every older one.
  const redone = tasks
    .filter((t, i) => t.status === "failed" && tasks.slice(0, i).some((n) => n.type === t.type && (t.type === "score" || n.payload === t.payload)))
    .map((t) => t.id);
  return Response.json({ active, recent, redone });
}
