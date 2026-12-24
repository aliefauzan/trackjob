import { Check, ChevronDown, ChevronRight, KeyRound, ListChecks, Mail, Search } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import { Banner, Chip, CompanyLogo, due, EmptyState, num, PageHead, Score, SectionHead, StatCard, type Tone } from "@/components/ui";
import { activeRun } from "@/lib/hunt/store";
import { latestApplyRuns, listMail } from "@/lib/apply-runs";
import { bestMatches } from "@/lib/best-matches";
import { place } from "@/lib/job-text";
import { hasPastApplications, setupSteps } from "@/lib/onboarding";
import * as repo from "@/lib/repo";
import { loginsNeeded } from "@/lib/session-status";
import { setupCopy } from "@/lib/setup-copy";
import { todayTasks, type TodayTask } from "@/lib/today";
import { ACTIVE_STAGES, INTERVIEW_STAGES } from "@/lib/types";
import { FirstRun } from "./first-run";

export const metadata = { title: "Hari ini" };

const BIG_CARDS = 3;
const SITE = { linkedin: "LinkedIn", threads: "Threads" } as const;

export default async function Today() {
  const [counts, jobs, matches, setup, mails] = await Promise.all([
    repo.stageCounts(),
    repo.listJobs({ stages: ["ready", ...ACTIVE_STAGES], limit: 2000 }),
    bestMatches(),
    setupSteps(),
    listMail(200),
  ]);
  const answer = mails.filter((m) => !m.done && (m.needs_reply || m.kind === "draft"));
  const required = setup.filter((s) => !s.optional);
  const next = required.find((s) => !s.done);
  // Someone who already has applications or matches keeps their day; the open step becomes a notice.
  if (next && jobs.length === 0 && matches.jobs.length === 0 && !hasPastApplications(counts)) return <FirstRun steps={required} hunting={(await activeRun()) != null} />;

  const tasks = todayTasks(jobs, await latestApplyRuns(jobs.filter((j) => j.stage === "ready").map((j) => j.id)));
  const logins = loginsNeeded();
  const found = matches.jobs.length;
  const stages = [
    { label: "Siap dikirim", value: counts.ready },
    { label: "Nunggu balasan", value: counts.applied },
    { label: "Tes dan interview", value: INTERVIEW_STAGES.reduce((n, s) => n + counts[s], 0) },
    { label: "Dapat offer", value: counts.offer + counts.accepted },
  ];
  const date = new Date().toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long" }).replace(",", "");

  return (
    <>
      <PageHead
        title={tasks.length ? `Ada ${num(tasks.length)} yang perlu lo kerjain` : answer.length ? "Tinggal balas email" : "Beres semua hari ini"}
        sub={date}
        actions={
          <Link href="/hunt" className="btn btn-glow max-md:size-[42px] max-md:px-0">
            <Search aria-hidden className="size-[17px] md:hidden" />
            <span className="max-md:sr-only">Cari loker baru</span>
          </Link>
        }
      />

      {(answer.length > 0 || logins.length > 0 || next) && (
        <div className="mb-6 space-y-3">
          {answer.length > 0 && (
            <Banner
              title={`${num(answer.length)} email nunggu balasan lo`}
              icon={<Mail aria-hidden className="size-[18px]" />}
              action={<Link href="/lamaran/kabar" className="btn btn-primary">Buka kabar</Link>}
            >
              {[...new Set(answer.map((m) => m.company))].slice(0, 3).join(", ")}
            </Banner>
          )}
          {logins.length > 0 && (
            <Banner
              title={`${logins.map((s) => SITE[s]).join(" dan ")} minta login`}
              icon={<KeyRound aria-hidden className="size-[18px]" />}
              action={<Link href="/settings#accounts" className="btn btn-primary">Login dulu</Link>}
            >
              Pencarian terakhir kepotong, jadi ada loker yang kelewat.
            </Banner>
          )}
          {next && (
            <Banner
              tone="blue"
              title={`Setelan belum lengkap: ${setupCopy(next).title.replace(/^./, (c) => c.toLowerCase())}`}
              icon={<ListChecks aria-hidden className="size-[18px]" />}
              action={<Link href={next.href} className="btn">{setupCopy(next).button}</Link>}
            >
              {`${required.filter((s) => s.done).length} dari ${required.length} langkah beres.`}
            </Banner>
          )}
        </div>
      )}

      {tasks.length === 0 ? (
        <EmptyState icon={<Check />} title={answer.length ? "Selain email, nggak ada yang perlu dikerjain" : "Nggak ada yang perlu dikerjain"} action={found > 0 ? <Link href="/jobs" className="btn btn-primary btn-lg">Lihat {num(found)} loker cocok</Link> : undefined}>
          {counts.applied > 0 ? `${num(counts.applied)} lamaran lagi nunggu balasan. ` : ""}Kalau ada yang harus lo lakuin, munculnya di sini.
        </EmptyState>
      ) : (
        <section aria-label="Yang perlu lo kerjain">
          <TaskGrid tasks={tasks.slice(0, BIG_CARDS)} />
          {tasks.length > BIG_CARDS && (
            <details className="group mt-3.5">
              <summary className="btn cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                <span className="group-open:hidden">Lihat {num(tasks.length - BIG_CARDS)} lagi</span>
                <span className="hidden group-open:inline">Tutup lagi</span>
                <ChevronDown aria-hidden className="size-3.5 transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-3.5">
                <TaskGrid tasks={tasks.slice(BIG_CARDS)} />
              </div>
            </details>
          )}
        </section>
      )}

      <section className="mt-9">
        <SectionHead title="Lamaran lo sampai mana" action={<Link href="/lamaran" className="quiet-link">Lihat semua</Link>} />
        <div className="mt-3.5 grid grid-cols-2 gap-3 md:flex md:gap-2.5">
          {stages.map((s, i) => (
            <Fragment key={s.label}>
              {i > 0 && <ChevronRight aria-hidden className="size-4 shrink-0 self-center text-muted-foreground max-md:hidden" />}
              <div className="min-w-0 md:flex-1 [&>a]:h-full">
                <StatCard label={s.label} value={s.value} href="/lamaran" />
              </div>
            </Fragment>
          ))}
        </div>
      </section>

      {found > 0 && (
        <section className="mt-9">
          <SectionHead title="Loker baru yang cocok" action={<Link href="/jobs" className="quiet-link">Lihat {num(found)} loker</Link>} />
          <ul className="mt-3.5 grid grid-cols-2 gap-x-3.5 gap-y-6 md:grid-cols-3 xl:grid-cols-5">
            {matches.jobs.slice(0, 5).map((j) => {
              const where = place(j.location, true);
              return (
                <li key={j.id} className="group relative min-w-0 max-md:nth-[n+5]:hidden md:max-xl:nth-[n+4]:hidden">
                  <span aria-hidden className="flex h-32 items-center justify-center rounded-[14px] bg-muted transition-colors group-hover:bg-recessed">
                    <CompanyLogo src={j.company_logo} name={j.company} size={72} />
                  </span>
                  <Link href={`/jobs/${j.id}`} className="mt-2.5 line-clamp-2 text-[15px] leading-[21px] font-semibold after:absolute after:inset-0">{j.title}</Link>
                  <p className="mt-0.5 line-clamp-1 text-[14px] leading-5 text-muted-foreground">{j.company}{where && `, ${where}`}</p>
                  <p className="mt-0.5 text-[14px] leading-5 font-semibold">
                    <Score value={j.score ?? j.fit.score} estimate={j.score == null} className="" /> <span className={j.score == null || j.score < 70 ? "text-warning" : "text-success"}>cocok</span>
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </>
  );
}

const DUE_CHIP: Record<string, Tone> = { overdue: "red", soon: "amber", later: "gray" };

function TaskGrid({ tasks }: { tasks: TodayTask[] }) {
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-3.5">
      {tasks.map((t) => {
        const [job] = t.jobs;
        const when = due(t.dueAt, t.interview);
        const chip = when ? { tone: DUE_CHIP[when.tone], text: when.text } : t.stuck ? { tone: "amber" as const, text: "Asisten butuh lo" } : job.stage === "ready" ? { tone: "blue" as const, text: "Siap dikirim" } : null;
        const cta = "btn btn-primary btn-lg w-full";
        return (
          <li key={`${job.id}-${t.title}`} className="card flex flex-col p-4 md:p-5">
            <div className="flex items-center gap-3.5 md:flex-wrap md:justify-between md:gap-2">
              <CompanyLogo src={job.company_logo} name={job.company} size={52} />
              <div className="min-w-0 md:hidden">
                <TaskTitle>{t.title}</TaskTitle>
                {!t.title.includes(job.company) && <p className="truncate text-[14px] leading-5 text-muted-foreground">{t.detail}</p>}
                {chip && <p className={`text-[14px] leading-5 ${chip.tone === "red" ? "text-destructive" : "text-muted-foreground"}`}>{chip.text}</p>}
              </div>
              {chip && <Chip tone={chip.tone} className="max-md:hidden">{chip.text}</Chip>}
            </div>
            <div className="mt-[18px] max-md:hidden">
              <TaskTitle>{t.title}</TaskTitle>
              <p className="mt-1.5 line-clamp-2 text-[14px] leading-5 text-muted-foreground">{t.detail}</p>
            </div>
            <div className="mt-auto pt-3.5 md:pt-[18px]">
              {t.action.external ? (
                <a href={t.action.href} target="_blank" rel="noreferrer" className={cta} aria-label={`${t.action.label}: ${t.title} (tab baru)`}>{t.action.label}</a>
              ) : (
                <Link href={t.action.href} className={cta} aria-label={`${t.action.label}: ${t.title}`}>{t.action.label}</Link>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const TaskTitle = ({ children }: { children: string }) => <h2 className="line-clamp-2 text-[16px] leading-[22px] font-semibold tracking-[-0.012em] md:text-[18px] md:leading-6">{children}</h2>;
