import Link from "next/link";
import { Check, Mail, Undo2 } from "lucide-react";
import { CopyLine } from "@/components/apply-button";
import { ActionButton } from "@/components/client";
import { Chip, CompanyLogo, EmptyState, fmtDate, num, PageHead, SectionHead, StageBadge } from "@/components/ui";
import { listMail } from "@/lib/apply-runs";
import { webUrl } from "@/lib/chrome-tab";
import * as repo from "@/lib/repo";
import type { JobRow, MailItem } from "@/lib/types";
import { markMailDone } from "../actions";

export const metadata = { title: "Kabar dari email" };

const ASK = "Cek email lamaran gw, lalu laporin ke TrackJob";

export default async function KabarPage() {
  const mails = await listMail(200);
  const ids = [...new Set(mails.flatMap((m) => (m.job_id ? [m.job_id] : [])))];
  const jobs = new Map((await Promise.all(ids.map((id) => repo.getJob(id)))).flatMap((j) => (j ? [[j.id, j] as const] : [])));

  const news = mails.filter((m) => !m.done && m.kind === "reply");
  const drafts = mails.filter((m) => !m.done && m.kind === "draft");
  const done = mails.filter((m) => m.done);
  const left = news.length + drafts.length;

  return (
    <>
      <PageHead
        back={{ href: "/lamaran", label: "Lamaran" }}
        title={left ? `${num(left)} kabar dari email` : "Kabar dari email"}
        sub="Asisten baca email lo dan nyatet ringkasannya di sini. Emailnya nggak diubah"
      />

      {!mails.length ? (
        <EmptyState icon={<Mail />} title="Belum ada kabar">
          Ini opsional. Kalau asisten lo punya akses ke email, dia bisa baca balasan lamaran, ganti tahapnya, dan nyiapin draft balasan. Lo yang klik kirim. TrackJob cuma nyimpen satu baris ringkasan dan link-nya.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          {news.length > 0 && (
            <section className="card px-5 py-1.5" aria-labelledby="balasan">
              <h2 id="balasan" className="sr-only">Balasan</h2>
              <ul>{news.map((m) => <Row key={m.id} mail={m} job={m.job_id ? jobs.get(m.job_id) : undefined} />)}</ul>
            </section>
          )}
          {drafts.length > 0 && (
            <section className="card px-5 pt-5 pb-1.5">
              <SectionHead title="Draft yang siap lo kirim" sub="Asisten sudah nulis draft-nya. Cek dulu, lalu klik kirim di email lo" />
              <ul className="mt-3">{drafts.map((m) => <Row key={m.id} mail={m} job={m.job_id ? jobs.get(m.job_id) : undefined} />)}</ul>
            </section>
          )}
          {!left && <p className="card px-6 py-10 text-center text-[15px] text-muted-foreground">Semua kabar sudah beres.</p>}
          {done.length > 0 && (
            <details className="card px-5 py-2">
              <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-semibold">Sudah beres <span className="ml-2 font-normal text-muted-foreground">{num(done.length)}</span></summary>
              <ul>{done.map((m) => <Row key={m.id} mail={m} job={m.job_id ? jobs.get(m.job_id) : undefined} />)}</ul>
            </details>
          )}
        </div>
      )}

      <section className="card card-pad mt-6">
        <SectionHead title={mails.length ? "Cek email lagi" : "Cara mulai"} sub="Buka asisten lo di folder TrackJob, lalu tempel ini" />
        <div className="mt-3"><CopyLine text={ASK} /></div>
      </section>
    </>
  );
}

function Row({ mail, job }: { mail: MailItem; job: JobRow | undefined }) {
  const href = webUrl(mail.url) ? mail.url : null;
  const main = !mail.done && (mail.needs_reply || mail.kind === "draft");
  return (
    <li className="flex flex-wrap items-center gap-x-3.5 gap-y-3 border-t border-border py-3.5 first:border-t-0">
      <CompanyLogo src={job?.company_logo ?? null} name={mail.company} size={42} />
      <div className="min-w-0 flex-1 basis-52">
        <p className="text-[15px] leading-[21px] font-semibold [overflow-wrap:anywhere]">{job ? <Link href={`/jobs/${job.id}`} className="hover:underline">{mail.company}</Link> : mail.company}</p>
        <p className="text-[14px] leading-5 text-[#45413f] [overflow-wrap:anywhere]">{mail.summary}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 max-sm:w-full">
        <span className="text-[14px] text-muted-foreground">{fmtDate(mail.mailed_at)}</span>
        {mail.needs_reply && !mail.done && <Chip tone="red">Minta dibalas</Chip>}
        {job && <StageBadge stage={job.stage} />}
        <span className="flex gap-2 max-sm:ml-auto">
          <ActionButton action={markMailDone.bind(null, mail.id, !mail.done)} className="btn btn-ghost btn-icon max-md:w-10" label={mail.done ? `Balikin kabar ${mail.company}` : `Tandai beres: ${mail.company}`}>
            {mail.done ? <Undo2 aria-hidden className="size-4" /> : <Check aria-hidden className="size-4" />}
          </ActionButton>
          {href && (
            <a href={href} target="_blank" rel="noreferrer" className={`btn ${main ? "btn-primary" : ""}`} aria-label={`${mail.kind === "draft" ? "Buka draft" : mail.needs_reply ? "Balas email" : "Buka email"} ${mail.company} (tab baru)`}>
              {mail.kind === "draft" ? "Buka draft" : mail.needs_reply && !mail.done ? "Balas" : "Buka"}
            </a>
          )}
        </span>
      </div>
    </li>
  );
}
