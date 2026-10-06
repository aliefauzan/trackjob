import { getDb } from "@/lib/db";
import type { TaskRow } from "@/lib/types";

/** Polled by the TaskWatcher in the sidebar. */
export async function GET() {
  const db = getDb();
  const active = db.prepare("SELECT * FROM tasks WHERE status IN ('queued','running') ORDER BY id").all() as TaskRow[];
  const recent = db
    .prepare("SELECT id, type, status, error, finished_at FROM tasks WHERE status IN ('done','failed') ORDER BY id DESC LIMIT 5")
    .all() as Pick<TaskRow, "id" | "type" | "status" | "error" | "finished_at">[];
  return Response.json({ active, lastFinishedId: recent[0]?.id ?? 0, recent });
}
