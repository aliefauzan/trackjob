import { ChartNoAxesColumn } from "lucide-react";
import Link from "next/link";
import { MenuBack } from "@/components/menu-back";
import { SiteLogo } from "@/components/site-logo";
import { Bar, EmptyState, num, PageHead, SectionHead, StatCard } from "@/components/ui";
import { replyTitle, siteOutcomes, weeklySent, type Week } from "@/lib/analytics";
import * as repo from "@/lib/repo";

export const metadata = { title: "Analitik" };

const longDate = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { day: "numeric", month: "long", ...(new Date(iso).getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
const pct = (x: number) => `${Math.round(x * 100)}%`;

export default async function AnalyticsPage() {
  const [totals, dates, gaps, outcomes] = await Promise.all([repo.applicationTotals(), repo.appliedDates(), repo.skillGaps(40, 6), repo.sourceOutcomes()]);
  const { sent, replied, advanced, offer } = totals;
  const weeks = weeklySent(dates, new Date());
  const thisWeek = weeks.at(-1)?.count ?? 0;
  const lastWeek = weeks.at(-2)?.count ?? 0;
  const undated = sent - dates.length;
  const sites = siteOutcomes(outcomes);
  const bestChance = Math.max(...sites.map((s) => s.chance), 0);
  const rejected = replied - advanced;
  /** The phone shows the numbers only. */
  const hint = (text: string) => <span className="max-lg:hidden">{text}</span>;

  return (
    <>
      <MenuBack />
      <PageHead title={replyTitle(sent, replied)} sub={dates.length ? `Semua lamaran sejak ${longDate(dates[0])}` : "Angkanya muncul setelah lamaran pertama terkirim"} />
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-3.5">
          <StatCard label="Terkirim" value={sent} hint={hint(thisWeek ? `${num(thisWeek)} di minggu ini` : lastWeek ? `${num(lastWeek)} di minggu lalu` : "nggak ada dua minggu ini")} />
          <StatCard label="Dibalas" value={replied} hint={hint(sent ? `${pct(replied / sent)} dari yang dikirim` : "belum ada")} />
          <StatCard label="Lanjut tahap" value={advanced} hint={hint(rejected ? `${num(rejected)}${advanced ? " lainnya" : ""} ditolak` : "belum ada yang ditolak")} />
          <StatCard label="Offer" value={offer} hint={hint(offer ? `${pct(offer / sent)} dari yang dikirim` : "belum ada")} />
        </div>

        {sent === 0 && (
          <EmptyState icon={<ChartNoAxesColumn />} title="Belum ada yang bisa dihitung" action={<Link href="/jobs" className="btn btn-primary">Lihat loker</Link>}>
            Kirim lamaran pertama lo, lalu balik ke sini buat lihat mana yang paling jalan.
          </EmptyState>
        )}

        {(sent > 0 || gaps.length > 0) && (
          <div className="grid gap-3.5 lg:grid-cols-2">
            {sent > 0 && <WeekCard weeks={weeks} undated={undated} />}
            {gaps.length > 0 && (
              <section className="card card-pad max-lg:order-first">
                <SectionHead title="Skill yang sering diminta" sub="Belum ada di CV lo" />
                <ul className="mt-3 space-y-[13px]">
                  {gaps.map((g) => (
                    <li key={g.skill} className="flex items-center gap-3 text-[14px] leading-5">
                      <span className="w-[84px] shrink-0 [overflow-wrap:anywhere] lg:w-[110px]">{g.skill}</span>
                      <Bar value={g.count / gaps[0].count} />
                      <span className="shrink-0 text-right font-semibold lg:w-[60px]">{num(g.count)}<span className="max-lg:sr-only"> loker</span></span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        {sites.length > 0 && (
          <section className="card overflow-hidden">
            <div className="px-5 pt-5">
              <SectionHead title="Situs mana yang paling jalan" sub="Lanjut artinya sampai screening, tes, atau interview. Cuma situs dengan 5 lamaran atau lebih" />
            </div>
            <table className="table stack-table mt-2">
              <thead>
                <tr>
                  <th className="w-[27%]">Situs</th>
                  <th className="w-[15%]">Terkirim</th>
                  <th className="w-[15%]">Ditolak</th>
                  <th className="w-[15%]">Lanjut</th>
                  <th>Peluang lanjut</th>
                </tr>
              </thead>
              <tbody>
                {sites.map((s) => (
                  <tr key={s.name} className="max-[1099px]:grid-cols-3">
                    <td>
                      <span className="flex items-center gap-3 text-[15px] font-semibold"><SiteLogo name={s.name} />{s.name}</span>
                    </td>
                    <td data-label="Terkirim">{num(s.sent)}</td>
                    <td data-label="Ditolak">{num(s.rejected)}</td>
                    <td data-label="Lanjut"><span className={s.advanced ? "font-semibold" : "text-muted-foreground"}>{num(s.advanced)}</span></td>
                    <td data-label="Peluang lanjut" data-wide>
                      <span className="flex items-center gap-4">
                        <Bar className="h-2.5" value={bestChance ? s.chance / bestChance : 0} />
                        <span className="w-9 shrink-0 text-right font-semibold">{pct(s.chance)}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </>
  );
}

function WeekCard({ weeks, undated }: { weeks: Week[]; undated: number }) {
  const max = Math.max(...weeks.map((w) => w.count), 1);
  const label = (w: Week, i: number) => (i === weeks.length - 1 ? "Minggu ini" : new Date(`${w.start}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short" }));
  return (
    <section className="card card-pad flex flex-col">
      <SectionHead title="Lamaran per minggu" />
      <ol className="mt-3 flex flex-1 items-end gap-2 lg:gap-3" aria-label="Lamaran terkirim per minggu, dihitung dari Senin">
        {weeks.map((w, i) => (
          <li key={w.start} className="flex min-w-0 flex-1 flex-col-reverse items-center text-center">
            <span className="mt-1.5 text-[12px] leading-4 text-muted-foreground lg:text-[13px] lg:leading-[18px]">{label(w, i)}</span>
            <span aria-hidden className={`w-full rounded-t-md ${w.count ? "bg-bar" : "bg-foreground"}`} style={{ height: w.count ? Math.max(3, Math.round((w.count / max) * 150)) : 3 }} />
            <span className="mb-1.5 text-[14px] leading-5 font-semibold">{num(w.count)}</span>
          </li>
        ))}
      </ol>
      {undated > 0 && <p className="mt-3 text-[13px] leading-[18px] text-muted-foreground">{num(undated)} lamaran terkirim nggak punya tanggal, jadi nggak ada di grafik ini.</p>}
    </section>
  );
}
