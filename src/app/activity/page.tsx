import { Clock } from "lucide-react";
import Link from "next/link";
import { TaskButton } from "@/components/client";
import { Chip, EmptyState, fmtDateTime, PageHead, Tabs, type Tone } from "@/components/ui";
import * as repo from "@/lib/repo";
import { failureReason } from "@/lib/task-failure";
import { settingsTabs } from "../settings/sections";
import { canRetry, taskJobId, taskName, taskPayload, taskResult, taskState, type TaskState } from "./describe";
import { RefreshButton } from "./refresh-button";

export const metadata = { title: "Aktivitas" };

const STATE: Record<TaskState, [Tone, string]> = {
  queued: ["gray", "Nunggu"],
  running: ["blue", "Lagi jalan"],
  done: ["green", "Selesai"],
  partial: ["amber", "Sebagian gagal"],
  failed: ["red", "Gagal"],
  cancelled: ["gray", "Dibatalin"],
};

/** `like this` in a reason is a command to copy. */
function WithCode({ text }: { text: string }) {
  return text.split("`").map((part, i) => (i % 2 ? <code key={i} className="font-mono text-[13px] text-foreground">{part}</code> : part));
}

export default async function ActivityPage() {
  const [tasks, lastScoringError] = await Promise.all([repo.listTasks(100), repo.lastScoringError()]);
  const jobIds = [...new Set(tasks.map(taskJobId).filter((id): id is number => id != null))];
  const jobs = new Map((await Promise.all(jobIds.map((id) => repo.getJob(id)))).flatMap((j) => (j ? [[j.id, j.company] as const] : [])));
  // Older runs did not keep their own error; the newest failed rating can show the last per-job reason.
  const newestFailedRating = tasks.find((t) => t.type === "score" && taskState(t) === "failed")?.id;

  return (
    <>
      <div className="lg:hidden"><PageHead back={{ href: "/menu", label: "Lainnya" }} title="Yang TrackJob kerjain" sub="Semua tugas di belakang layar" actions={<RefreshButton />} /></div>
      <div className="hidden lg:block">
        <PageHead title="Yang TrackJob kerjain" sub="Semua tugas di belakang layar" actions={<RefreshButton />} />
        <div className="mb-6"><Tabs label="Bagian pengaturan" items={settingsTabs("activity")} /></div>
      </div>

      {tasks.length === 0 ? (
        <EmptyState icon={<Clock />} title="Belum ada tugas">Pencarian, penilaian, dan CV yang TrackJob kerjain bakal muncul di sini.</EmptyState>
      ) : (
        <section className="card overflow-hidden">
          <table className="table stack-table">
            <caption className="sr-only">Tugas di belakang layar, yang terbaru paling atas</caption>
            <thead>
              <tr>
                <th scope="col" className="w-[29%]">Tugas</th>
                <th scope="col" className="w-[16%]">Waktu</th>
                <th scope="col" className="w-[13%]">Status</th>
                <th scope="col">Hasil</th>
                <th scope="col"><span className="sr-only">Tindakan</span></th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t, i) => {
                const state = taskState(t);
                const [tone, label] = STATE[state];
                const jobId = taskJobId(t);
                const company = jobId == null ? null : jobs.get(jobId);
                const name = taskName(t, company);
                const raw = t.error ?? (state === "failed" && t.id === newestFailedRating ? lastScoringError : null);
                const reason = state === "failed" ? failureReason(raw) : null;
                return (
                  <tr key={t.id}>
                    <td className="text-[15px] leading-[21px] font-semibold">{company ? <Link href={`/jobs/${jobId}`} className="title-link max-md:inline-flex max-md:min-h-10 max-md:items-center">{name}</Link> : name}</td>
                    <td data-label="Waktu" className="whitespace-nowrap text-[#45413f]">{fmtDateTime(t.created_at)}</td>
                    <td data-label="Status"><Chip tone={tone}>{label}</Chip></td>
                    <td data-label="Hasil" data-wide className="text-[#45413f]">
                      <span className="[overflow-wrap:anywhere]">{reason ? <WithCode text={reason} /> : taskResult(t)}</span>
                      {raw && raw !== reason && (
                        <details className="text-[13px] leading-[18px] text-muted-foreground">
                          <summary className="cursor-pointer py-1 underline decoration-border-strong underline-offset-3 max-md:py-[11px]">Pesan aslinya</summary>
                          <p className="max-w-prose whitespace-pre-wrap [overflow-wrap:anywhere]" lang="en">{raw}</p>
                        </details>
                      )}
                    </td>
                    <td data-actions className="text-right max-[1099px]:text-left max-[1099px]:empty:hidden">
                      {canRetry(t, tasks.slice(0, i)) ? <TaskButton type={t.type} payload={taskPayload(t)} label={`Coba lagi: ${name}`}>Coba lagi</TaskButton> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
      <p className="mt-4 text-[14px] leading-5 text-muted-foreground">
        Pencarian yang dijalanin dari terminal nggak masuk sini. Lihat semuanya di <Link href="/hunt" className="link">Pencarian</Link>.
      </p>
    </>
  );
}
