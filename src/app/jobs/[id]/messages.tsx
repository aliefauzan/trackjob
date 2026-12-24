import { Loader2, Mail } from "lucide-react";
import { runTask } from "@/app/actions";
import { TaskForm } from "@/components/client";
import { CopyButton } from "@/components/cv-editor";
import { SectionHead, timeAgo } from "@/components/ui";
import { messageKind, messageTitle } from "@/lib/job-text";
import { MESSAGE_KINDS } from "@/lib/llm/prompts";
import * as repo from "@/lib/repo";
import type { JobRow, MailItem } from "@/lib/types";

/** The message that fits the stage is picked beforehand. */
const firstKind = (job: JobRow) => (job.stage === "offer" ? "negotiation" : ["new", "shortlisted", "ready"].includes(job.stage) ? "outreach" : "follow_up");

export async function Messages({ job, writing, drafts }: { job: JobRow; writing: boolean; drafts: MailItem[] }) {
  const messages = (await repo.listDocuments(job.id)).filter((d) => d.kind === "message");
  return (
    <div className="min-w-0 space-y-3.5">
      <TaskForm
        className="card card-pad"
        action={async (fd: FormData) => {
          "use server";
          return runTask("message", { jobId: job.id, kind: String(fd.get("kind")), context: String(fd.get("context") ?? "") });
        }}
      >
        <fieldset>
          <legend className="h-section">Mau kirim pesan apa?</legend>
          <div className="mt-4 grid grid-cols-2 gap-2.5 md:grid-cols-4">
            {Object.keys(MESSAGE_KINDS).map((k) => (
              <label key={k} className="flex h-[46px] cursor-pointer items-center justify-center rounded-[12px] border border-border-strong text-[14px] font-medium text-[#45413f] hover:bg-hover has-checked:border-foreground has-checked:font-semibold has-checked:text-foreground has-checked:shadow-[inset_0_0_0_1px_var(--foreground)] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-foreground">
                <input type="radio" name="kind" value={k} defaultChecked={k === firstKind(job)} className="sr-only" />
                {messageKind(k)}
              </label>
            ))}
          </div>
        </fieldset>
        <label htmlFor="message-context" className="label mt-4">Tambahan, boleh kosong</label>
        <textarea id="message-context" name="context" rows={3} className="input" placeholder="Misalnya: interview sama siapa, apa yang dibahas" />
        <div className="mt-4 flex justify-end">
          <button className="btn btn-primary btn-lg" disabled={writing}>
            {writing && <Loader2 aria-hidden className="size-3.5 animate-spin" />} {writing ? "Lagi ditulis…" : "Buatin pesan"}
          </button>
        </div>
      </TaskForm>

      {drafts.map((d) => (
        <section key={d.id} className="card card-pad flex flex-wrap items-center justify-between gap-3">
          <SectionHead title="Draft di Gmail" sub={d.summary} />
          <a href={d.url} target="_blank" rel="noreferrer" className="btn btn-primary"><Mail aria-hidden className="size-3.5" /> Buka draft di Gmail</a>
        </section>
      ))}

      {messages.map((m) => {
        const { title, subject } = messageTitle(m.title);
        return (
          <section key={m.id} className="card card-pad">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SectionHead title={title} sub={`${subject ? `${subject}, ` : ""}${timeAgo(m.created_at)}`} />
              <CopyButton text={m.content} />
            </div>
            <p className="mt-4 rounded-[14px] bg-muted px-4 py-3.5 text-[14px] leading-[22px] whitespace-pre-line text-[#45413f] [overflow-wrap:anywhere]">{m.content}</p>
          </section>
        );
      })}
      {messages.length === 0 && drafts.length === 0 && <p className="px-1 text-[14px] text-muted-foreground">Belum ada pesan. Yang dibikin AI munculnya di sini, dan lo sendiri yang ngirim.</p>}
    </div>
  );
}
