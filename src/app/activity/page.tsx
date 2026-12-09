import { PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/components/ui";
import * as repo from "@/lib/repo";
import { failureReason, taskFailed } from "@/lib/task-failure";

export const metadata = { title: "Activity" };

const TONE: Record<string, string> = {
  queued: "bg-zinc-100 text-zinc-700",
  running: "bg-sky-100 text-sky-800",
  done: "bg-emerald-100 text-emerald-800",
  failed: "bg-red-100 text-red-800",
  "done with errors": "bg-amber-100 text-amber-900",
  cancelled: "bg-zinc-100 text-zinc-600",
};

const TASK_LABEL: Record<string, string> = {
  scrape: "Job search",
  score: "AI rating",
  tailor: "Tailor CV + cover letter",
  parse_cv: "Read master CV",
  prep: "Interview prep pack",
  apply: "Apply assistant",
  pipeline: "Scheduled run",
  render_cv: "Render CV PDF",
  message: "Draft message",
  outreach: "Outreach message",
};

function parse(json: string | null | undefined): unknown {
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    return json;
  }
}

/** One readable line for what a task was asked to do. */
function describePayload(raw: string): string {
  const p = parse(raw);
  if (!p || typeof p !== "object") return "";
  const o = p as Record<string, unknown>;
  const parts: string[] = [];
  if (Array.isArray(o.jobIds)) parts.push(`${o.jobIds.length} job${o.jobIds.length === 1 ? "" : "s"}`);
  if (typeof o.jobId === "number") parts.push(`job #${o.jobId}`);
  for (const [k, v] of Object.entries(o)) {
    if (k === "jobIds" || k === "jobId") continue;
    if (typeof v === "string") parts.push(`${k}: ${v.includes("/") ? v.split("/").pop() : v}`);
    else if (typeof v === "number" || typeof v === "boolean") parts.push(`${k}: ${v}`);
  }
  return parts.join(" · ");
}

/** Turn a JSON result like {"scored":3,"failed":0} into "scored 3 · failed 0". */
function describeResult(raw: string | null | undefined): string {
  const r = parse(raw);
  if (r == null) return "";
  if (typeof r !== "object") return String(r);
  return Object.entries(r as Record<string, unknown>)
    .map(([k, v]) => (v && typeof v === "object" ? `${k}: ${Object.entries(v).map(([a, b]) => `${a} ${typeof b === "object" ? "…" : b}`).join(", ")}` : `${k} ${v}`))
    .join(" · ");
}

export default async function ActivityPage() {
  const [tasks, lastScoringError] = await Promise.all([repo.listTasks(100), repo.lastScoringError()]);
  const newestFailedRating = tasks.find((t) => t.type === "score" && taskFailed(t))?.id;
  return (
    <>
      <PageHeader
        title="Activity"
        subtitle="Background work started from this app: searches, AI ratings, tailoring. Searches run from the terminal (pnpm scrape) are not listed here."
      />
      <div className="card overflow-x-auto">
        <table className="table stack-table w-full min-w-[44rem] table-fixed text-sm">
          <caption className="sr-only">Background tasks, newest first</caption>
          <thead>
            <tr>
              <th className="w-[26%]">Task</th>
              <th className="w-[12%]">Status</th>
              <th className="w-[18%]">Started</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {tasks.map((t) => {
              const result = t.error ? "" : describeResult(t.result) || (t.progress ?? "");
              // A finished task where every item failed is a failure, whatever the status says.
              const allFailed = t.status === "done" && taskFailed(t);
              const r = parse(t.result) as { errors?: unknown } | null;
              const partial = !allFailed && t.status === "done" && !!r && typeof r === "object" && Number(r.errors ?? 0) > 0;
              const status = allFailed ? "failed" : partial ? "done with errors" : t.status;
              // Older runs did not keep their own error; the newest failed rating can show the last per-job reason.
              const reason = allFailed ? failureReason(t.error ?? (t.id === newestFailedRating ? lastScoringError : null)) : null;
              const error = t.error?.replace(/Claude error \(success\)/g, "Claude error");
              return (
                <tr key={t.id} className="align-top">
                  <td>
                    <div className="font-medium">{TASK_LABEL[t.type] ?? t.type}</div>
                    <div className="line-clamp-2 text-xs break-words text-muted-foreground" title={t.payload !== "{}" ? t.payload : undefined}>
                      {describePayload(t.payload)}
                    </div>
                  </td>
                  <td data-label="Status">
                    <span className={`badge ${TONE[status] ?? ""}`}>{status}</span>
                  </td>
                  <td data-label="Started" className="whitespace-nowrap text-muted-foreground">{fmtDateTime(t.created_at)}</td>
                  <td data-label="Result" data-wide className="text-xs break-words">
                    {error ? (
                      <details className="text-red-700">
                        <summary className="cursor-pointer">{failureReason(error).slice(0, 140)}</summary>
                        <p className="mt-1 whitespace-pre-wrap">{error}</p>
                      </details>
                    ) : (
                      <>
                        <span className={`line-clamp-3 ${allFailed ? "text-red-700" : "text-foreground"}`} title={result}>{result}</span>
                        {reason && <span className="mt-1 block text-red-700">Why: {reason}</span>}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
