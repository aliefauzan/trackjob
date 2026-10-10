import { PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/components/ui";
import * as repo from "@/lib/repo";

const TONE: Record<string, string> = {
  queued: "bg-zinc-100 text-zinc-600",
  running: "bg-sky-100 text-sky-800",
  done: "bg-emerald-100 text-emerald-800",
  failed: "bg-red-100 text-red-700",
  cancelled: "bg-zinc-100 text-zinc-400",
};

export default async function ActivityPage() {
  const tasks = await repo.listTasks(100);
  return (
    <>
      <PageHeader title="Activity" subtitle="Background work run by the worker. If tasks stay queued, make sure `pnpm dev` (or `pnpm worker`) is running." />
      <div className="card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-zinc-100 text-left text-xs text-zinc-500">
            <tr>
              <th className="px-4 py-2 font-medium">#</th>
              <th className="px-4 py-2 font-medium">Task</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Created</th>
              <th className="px-4 py-2 font-medium">Result</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-50">
            {tasks.map((t) => (
              <tr key={t.id} className="align-top">
                <td className="px-4 py-2 text-zinc-400 tabular-nums">{t.id}</td>
                <td className="px-4 py-2">
                  <div className="font-medium">{t.type}</div>
                  <div className="font-mono text-xs text-zinc-400">{t.payload !== "{}" ? t.payload : ""}</div>
                </td>
                <td className="px-4 py-2">
                  <span className={`badge ${TONE[t.status]}`}>{t.status}</span>
                </td>
                <td className="px-4 py-2 whitespace-nowrap text-zinc-500">{fmtDateTime(t.created_at)}</td>
                <td className="max-w-md px-4 py-2 text-xs break-words text-zinc-600">
                  {t.error ? <span className="text-red-600">{t.error}</span> : (t.result ?? t.progress ?? "")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
