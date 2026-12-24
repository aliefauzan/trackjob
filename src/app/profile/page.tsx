import { ChevronDown, ExternalLink, FileText } from "lucide-react";
import type { ReactNode } from "react";
import { saveMasterCv } from "@/app/actions";
import { CvEditor } from "@/components/cv-editor";
import { MenuBack } from "@/components/menu-back";
import { ProfileTabs } from "@/components/profile-tabs";
import { Banner, Chip, CompanyLogo, num, PageHead, SectionHead, timeAgo } from "@/components/ui";
import { DOCS_TAB_LIMIT, DOCS_TAB_WARN, type CvDocsConfig } from "@/lib/config";
import { docHome, docLink, type DocHome } from "@/lib/cv/doc-home";
import { CV_MASTER_DATA_PATH } from "@/lib/cv/master-docs";
import { renderCvHtml } from "@/lib/cv/render";
import { currentOwnerId } from "@/lib/auth";
import * as repo from "@/lib/repo";
import { getConfig, getProfile } from "@/lib/settings";
import { failureCard } from "@/lib/task-failure";
import { ownsThisComputer } from "@/lib/this-computer";
import type { Cv } from "@/lib/types";
import { CvDocLinkForm, CvUpload, SyncFromDocs } from "./forms";

export const metadata = { title: "CV" };

const isRecent = (at: string | null) => !!at && Date.now() - new Date(at).getTime() < 10_000;

export default async function ProfilePage() {
  const [profile, tailoring, docs, answers, tasks] = await Promise.all([getProfile(), getConfig("tailoring"), getConfig("cv_docs"), repo.listAnswers(), repo.listTasks(100)]);
  const seen = profile.updatedAt;
  const parsing = tasks.some((task) => task.type === "parse_cv" && ["queued", "running"].includes(task.status));
  const last = tasks.find((task) => task.type === "parse_cv");
  const failed = last?.status === "failed" ? failureCard(last.error) : null;
  // The file belongs to the person who set up this computer.
  const canSync = !!CV_MASTER_DATA_PATH && (await ownsThisComputer(await currentOwnerId()));
  const inDocs = tailoring.cvHome === "docs";
  const { cv } = profile;
  const home = docHome(tailoring.cvDocUrl);

  return (
    <>
      <MenuBack />
      <PageHead
        title={inDocs ? "CV lo di Google Docs" : cv ? "CV lo siap dipakai" : "Masukin CV lo dulu"}
        sub={inDocs ? "Satu dokumen, satu tab buat tiap lamaran" : "Semua CV buat lamaran diambil dari sini. Yang nggak ada di sini nggak bakal ditulis"}
        actions={inDocs && home && <a href={home.url} target="_blank" rel="noreferrer" className="btn btn-primary"><ExternalLink aria-hidden className="size-3.5" /> Buka Google Docs</a>}
      />
      <ProfileTabs active="cv" answers={answers.filter((a) => a.answer.trim()).length} />
      <div className="space-y-6">
        {inDocs && <DocsHome docs={docs} cv={cv} home={home} />}

        <section aria-labelledby="cv-data" className="space-y-3.5">
          {inDocs && (
            <div id="cv-data" className="pt-2">
              <SectionHead title="Data CV di TrackJob" sub="AI nilai loker dari data ini, bukan dari Google Docs. Kalau CV utama lo berubah, samain di sini" />
            </div>
          )}

          {canSync && (
            <section className="card card-pad flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
              <div className="min-w-[min(100%,18rem)] flex-1">
                <h3 className="text-[15px] leading-[21px] font-semibold">Samain sama CV utama</h3>
                <p className="text-[14px] leading-5 text-muted-foreground">
                  Diambil dari <span className="[overflow-wrap:anywhere]">{CV_MASTER_DATA_PATH.split("/").pop()}</span>, file di balik CV utama di Google Docs. Judul singkat dan ringkasan di sini nggak berubah, data diri yang kosong ikut keisi.
                </p>
              </div>
              <SyncFromDocs />
            </section>
          )}

          {cv ? (
            <>
              <Fold title="Ubah isi CV" sub={`${summary(cv)}. Terakhir diubah ${timeAgo(profile.updatedAt)}`}>
                <p className="mb-4 text-[14px] leading-5 text-muted-foreground">Tulis versi paling lengkap: semua proyek, semua poin, semua skill. Tiap lamaran cuma ambil yang cocok.</p>
                <CvEditor
                  key={profile.updatedAt ?? "cv"}
                  saveLabel="Simpan CV"
                  initial={cv}
                  justSaved={isRecent(seen)}
                  onSave={async (json) => {
                    "use server";
                    return saveMasterCv(json, seen);
                  }}
                />
              </Fold>
              <Fold title="Lihat hasilnya" sub="Tampilan CV ini kalau jadi PDF" open={!inDocs}>
                <div className="rounded-[10px] border border-border bg-white p-3 lg:p-6">
                  <iframe sandbox="" srcDoc={renderCvHtml(cv)} className="h-[720px] w-full" title="Tampilan CV utama" />
                </div>
              </Fold>
              <Fold title="Ganti dari file atau teks" sub="AI baca filenya, lalu isi CV di atas diganti semua" open={parsing || !!failed}>
                <CvUpload parsing={parsing} failed={failed} />
              </Fold>
            </>
          ) : (
            <section className="card card-pad">
              <SectionHead title="Masukin CV utama lo" sub="AI baca filenya dan nyusun isinya. Lo bisa ubah lagi setelahnya" />
              <div className="mt-4"><CvUpload parsing={parsing} failed={failed} /></div>
            </section>
          )}
        </section>
      </div>
    </>
  );
}

const summary = (cv: Cv) => [`${num(cv.experience.length)} pengalaman`, `${num(cv.projects.length)} proyek`, `${num(cv.skills.reduce((a, s) => a + s.items.length, 0))} skill`].join(", ");

/** Every tab is called "CV - …": the prefix says nothing in a list of CVs. */
const shortName = (tab: string) => tab.replace(/^CV\s*[-–]\s*/i, "");

/** A card that opens and closes; its line under the title says what is inside. */
function Fold({ title, sub, open, children }: { title: string; sub: string; open?: boolean; children: ReactNode }) {
  return (
    <details className="card group" open={open}>
      <summary className="flex cursor-pointer list-none items-center gap-4 rounded-2xl px-5 py-4 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span role="heading" aria-level={3} className="block text-[15px] leading-[21px] font-semibold">{title}</span>
          <span className="block text-[14px] leading-5 text-muted-foreground">{sub}</span>
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="px-5 pb-5">{children}</div>
    </details>
  );
}

/** The CV Google Doc as the assistant last reported it. TrackJob cannot open the Doc itself. */
function DocsHome({ docs, cv, home }: { docs: CvDocsConfig; cv: Cv | null; home: DocHome | null }) {
  const checked = docs.reportedAt != null;
  const full = docs.tabs >= DOCS_TAB_LIMIT;
  const master = docLink(home);
  return (
    <>
      {!home && (
        <section className="card card-pad">
          <SectionHead title="Sambungin Google Docs lo" sub="Buka tab CV lo yang paling lengkap, salin alamatnya dari browser, lalu tempel di sini. Dokumennya nggak perlu dibikin publik" />
          <CvDocLinkForm />
        </section>
      )}
      {checked && docs.tabs >= DOCS_TAB_WARN && (
        <Banner
          tone="amber"
          title={full ? `Dokumennya penuh, ${docs.tabs} dari ${DOCS_TAB_LIMIT} tab` : `Dokumennya hampir penuh, ${docs.tabs} dari ${DOCS_TAB_LIMIT} tab`}
          action={home && <a href={home.url} target="_blank" rel="noreferrer" className="btn btn-primary">Pilih tab yang dihapus</a>}
        >
          {full ? "Hapus tab lama dulu biar CV baru bisa dibuat." : "Hapus tab lama sebelum tempatnya habis."} Nggak ada yang dihapus tanpa izin lo.
        </Banner>
      )}
      <div className="grid items-start gap-3.5 lg:grid-cols-[1.84fr_1fr] [&>*]:min-w-0">
        <div className="space-y-3.5">
          <section className="card card-pad">
            <SectionHead title="CV utama" sub="Semua CV lain diambil dari sini. Yang nggak ada di sini nggak bakal ditulis" />
            {master && (
              <div className="mt-4 flex items-center gap-3">
                <span aria-hidden className="flex size-[38px] shrink-0 items-center justify-center rounded-[10px] border border-border"><FileText className="size-[18px]" strokeWidth={1.8} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] leading-[21px] font-semibold">Tab CV utama</p>
                  <p className="text-[14px] leading-5 text-muted-foreground">{checked ? `Dokumennya dicek ${timeAgo(docs.reportedAt)}, ${docs.tabs} tab` : "Belum pernah dicek"}</p>
                </div>
                <a href={master} target="_blank" rel="noreferrer" className="btn" aria-label="Buka tab CV utama"><ExternalLink aria-hidden className="size-3.5" /> Buka</a>
              </div>
            )}
          </section>

          <section className="card px-5 pt-5 pb-2">
            <SectionHead title="CV per lamaran" sub="Dikelompokkan menurut jenis kerja" />
            {docs.groups.length ? (
              <ul className="mt-3">
                {docs.groups.map((g) => (
                  <li key={g.name} className="border-t border-border">
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden">
                        <FileText aria-hidden className="size-[17px] shrink-0" strokeWidth={1.8} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] leading-[21px] font-semibold">{g.name}</span>
                          <span className="block truncate text-[14px] leading-5 text-muted-foreground group-open:hidden">{g.cvs.map(shortName).join(", ") || "Belum ada CV"}</span>
                          <span className="hidden text-[14px] leading-5 text-muted-foreground group-open:block">{num(g.cvs.length)} CV</span>
                        </span>
                        <ChevronDown aria-hidden className="size-4 shrink-0 -rotate-90 text-muted-foreground transition-transform group-open:rotate-0" />
                      </summary>
                      <ul className="space-y-1.5 pb-3.5 pl-[29px] text-[14px] leading-5">
                        {g.cvs.map((name) => <li key={name} className="[overflow-wrap:anywhere]">{shortName(name)}</li>)}
                      </ul>
                    </details>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 border-t border-border py-4 text-[14px] leading-5 text-muted-foreground">
                {checked ? "Belum ada CV per lamaran di dokumennya." : "Belum pernah dicek. Daftarnya muncul setelah asisten lo buka dokumennya buat satu lamaran."}
              </p>
            )}
          </section>
        </div>

        <div className="space-y-3.5">
          {docs.waiting.length > 0 && (
            <section className="card card-pad">
              <SectionHead title="Nunggu tempat" sub="CV sudah ditulis, tapi belum bisa masuk Google Docs" />
              <ul className="mt-3 space-y-2.5">
                {docs.waiting.map((name) => (
                  <li key={name} className="flex items-center gap-3 text-[14px] leading-5 font-medium">
                    <CompanyLogo src={null} name={shortName(name)} size={34} />
                    <span className="min-w-0 flex-1">{shortName(name)}</span>
                    <Chip tone="amber">Nunggu</Chip>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {cv && cv.projects.length > 0 && (
            <section className="card px-5 pt-5 pb-1.5">
              <SectionHead title="Proyek di CV utama" />
              <ul className="mt-3">
                {cv.projects.map((p) => <li key={p.name} className="border-t border-border py-[11px] text-[14px] leading-5 font-medium">{p.name.split(/\s+[–—]\s+/)[0]}</li>)}
              </ul>
            </section>
          )}
        </div>
      </div>
    </>
  );
}
