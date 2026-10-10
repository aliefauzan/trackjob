import * as repo from "@/lib/repo";

/** Polled by the TaskWatcher in the sidebar. */
export async function GET() {
  const tasks = await repo.listTasks(100);
  const active = tasks.filter((task) => task.status === "queued" || task.status === "running").sort((a, b) => a.id - b.id);
  const recent = tasks.filter((task) => task.status === "done" || task.status === "failed").slice(0, 5);
  return Response.json({ active, lastFinishedId: recent[0]?.id ?? 0, recent });
}
