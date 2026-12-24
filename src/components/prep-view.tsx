import { ChevronDown, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { setChecklist } from "@/app/actions";
import { Checklist, CopyButton } from "@/components/cv-editor";
import { Points, SectionHead } from "@/components/ui";
import { readChecklistDone, readPrepPack } from "@/lib/stored-json";
import type { PrepPack, PrepRow } from "@/lib/types";

const CATEGORY: Record<PrepPack["likelyQuestions"][number]["category"], string> = {
  behavioral: "Pengalaman",
  technical: "Teknis",
  role: "Soal posisinya",
  company: "Soal perusahaan",
  culture: "Cara kerja",
  salary: "Gaji",
};

const isWeb = (url: string) => /^https?:\/\//i.test(url);
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** A section without any text is left out. */
const has = (part: object) => Object.values(part).some((v) => v.length > 0);

/** The interview pack of one application, most useful first. */
export function PrepView({ row }: { row: PrepRow }) {
  const p = readPrepPack(row.content);
  if (!p) return <p className="card card-pad text-[14px] leading-5 text-destructive">Bahan interview ini nggak kebaca. Klik Bikin ulang.</p>;
  const done = readChecklistDone(row.checklist_done, p.checklist.length);
  const { company, role } = p;
  return (
    <div className="space-y-3.5">
      {p.pitch && (
        <section className="card card-pad">
          <SectionHead title="Perkenalan 60 detik" action={<CopyButton text={p.pitch} label="Salin" />} />
          <p className="mt-2 text-[15px] leading-6 whitespace-pre-line [overflow-wrap:anywhere]">{p.pitch}</p>
        </section>
      )}

      {p.likelyQuestions.length > 0 && (
        <section className="card px-5 pt-5 pb-2">
          <SectionHead title="Pertanyaan yang mungkin keluar" sub="Klik buat lihat contoh jawaban dari pengalaman lo" />
          <div className="mt-3">
            {p.likelyQuestions.map((q, i) => (
              <details key={i} className="group border-t border-border" open={i === 0}>
                <summary className="flex min-h-[50px] cursor-pointer list-none items-center gap-3 py-3.5 text-[15px] leading-[21px] font-semibold [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1">{q.question}</span>
                  <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <div className="-mt-1.5 space-y-2 pb-4 text-[14px] leading-[22px]">
                  <p className="whitespace-pre-line">{q.suggestedAnswer}</p>
                  <p className="text-muted-foreground">{CATEGORY[q.category]}.{q.whyTheyAsk && ` Kenapa ditanya: ${q.whyTheyAsk}`}</p>
                </div>
              </details>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-3.5 md:grid-cols-2">
        <Points tone="gray" title="Tanya balik ke mereka" items={p.questionsToAsk} />
        {p.checklist.length > 0 && (
          <section className="rounded-[14px] bg-muted p-[18px] max-md:[&_label]:min-h-10 max-md:[&_label]:items-center">
            <h3 className="mb-2 text-[15px] leading-[21px] font-semibold text-[#45413f]">Cek sebelum mulai</h3>
            <Checklist
              key={row.id}
              items={p.checklist}
              done={done}
              onChange={async (d) => {
                "use server";
                await setChecklist(row.id, d);
              }}
            />
          </section>
        )}
      </div>

      {has(company) && <section className="card card-pad">
        <SectionHead title="Tentang perusahaannya" />
        <p className="mt-2 text-[14px] leading-[22px]">{company.overview}</p>
        <dl className="mt-4 space-y-3.5">
          <Row label="Usaha">{company.businessModel}</Row>
          <Row label="Produk">{company.products.length > 0 && <Lines items={company.products} />}</Row>
          <Row label="Budaya">{company.cultureAndValues.length > 0 && <Lines items={company.cultureAndValues} />}</Row>
          <Row label="Teknologi">{company.techStack.join(", ")}</Row>
          <Row label="Saingan">{company.competitors.join(", ")}</Row>
          <Row label="Berita">
            {company.recentNews.length > 0 && (
              <ul className="space-y-2.5">
                {company.recentNews.map((n, i) => (
                  <li key={i}>
                    {isWeb(n.url) ? <a href={n.url} target="_blank" rel="noreferrer" className="link">{n.title}</a> : <span className="font-medium">{n.title}</span>}
                    {n.date && <span className="text-muted-foreground"> {n.date}</span>}
                    <p className="text-muted-foreground">{n.why}</p>
                  </li>
                ))}
              </ul>
            )}
          </Row>
        </dl>
        {company.sources.length > 0 && (
          <details className="group mt-4 border-t border-border pt-3.5">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[14px] leading-5 font-medium text-[#45413f] max-md:min-h-10 [&::-webkit-details-marker]:hidden">
              <ChevronRight aria-hidden className="size-3.5 transition-transform group-open:rotate-90" /> Lihat sumber ({company.sources.length})
            </summary>
            <ul className="mt-2 space-y-1.5 text-[14px] leading-5">
              {company.sources.map((s) => (
                <li key={s} className="[overflow-wrap:anywhere]">{isWeb(s) ? <a href={s} target="_blank" rel="noreferrer" className="link" title={s}>{host(s)}</a> : s}</li>
              ))}
            </ul>
          </details>
        )}
      </section>}

      {has(role) && <section className="card card-pad">
        <SectionHead title="Posisinya" />
        <p className="mt-2 text-[14px] leading-[22px]">{role.whatTheyNeed}</p>
        <dl className="mt-4 space-y-3.5">
          <Row label="Syarat utama">{role.keyRequirements.length > 0 && <Lines items={role.keyRequirements} />}</Row>
          <Row label="Kekuatan lo">{role.yourStrengths.length > 0 && <Lines items={role.yourStrengths} />}</Row>
          <Row label="Yang kurang">
            {role.gapsAndHowToAddress.length > 0 && (
              <ul className="space-y-2.5">
                {role.gapsAndHowToAddress.map((g, i) => (
                  <li key={i}>
                    <span className="font-medium">{g.gap}</span>
                    <p className="text-muted-foreground">{g.approach}</p>
                  </li>
                ))}
              </ul>
            )}
          </Row>
        </dl>
      </section>}

      {p.salaryNotes && (
        <section className="card card-pad">
          <SectionHead title="Gaji" />
          <p className="mt-2 text-[14px] leading-[22px] whitespace-pre-line">{p.salaryNotes}</p>
        </section>
      )}
    </div>
  );
}

/** Label and text side by side; on a phone the text goes under the label. Nothing without text. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <div className="text-[14px] leading-[22px] sm:flex sm:gap-4">
      <dt className="w-[94px] shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 flex-1 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

function Lines({ items }: { items: string[] }) {
  if (items.length === 1) return items[0];
  return <ul className="list-disc space-y-1 pl-4">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
}
