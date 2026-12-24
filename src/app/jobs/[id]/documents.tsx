import { Download, RefreshCw } from "lucide-react";
import { saveDocument } from "@/app/actions";
import { TaskButton } from "@/components/client";
import { CoverageReport } from "@/components/coverage";
import { CvDocForm } from "@/components/cv-doc";
import { CvEditor, TextDocEditor } from "@/components/cv-editor";
import { Points, SectionHead } from "@/components/ui";
import type { TailoringConfig } from "@/lib/config";
import { cv2Schema, docChanges, isCv2, readCv2Report, renderCv2Html } from "@/lib/cv/cv2";
import { fileHref } from "@/lib/cv/files";
import { docHome } from "@/lib/cv/doc-home";
import { getConfig } from "@/lib/settings";
import { cvLanguage, renderCvHtml } from "@/lib/cv/render";
import * as repo from "@/lib/repo";
import { safeJson } from "@/lib/settings";
import { cvSchema, type DocumentRow, type JobRow } from "@/lib/types";

/** CV dan surat: the CV in Google Docs and the one TrackJob makes, the user's own kind first. */
export async function Documents({ job, cvHome, tailoring }: { job: JobRow; cvHome: TailoringConfig["cvHome"]; tailoring: boolean }) {
  const all = await repo.listDocuments(job.id);
  const [cvDoc, ...oldCvs] = all.filter((d) => d.kind === "cv");
  const [letter, ...oldLetters] = all.filter((d) => d.kind === "cover_letter");
  const lang = cvLanguage((await getConfig("llm")).documentLanguage, repo.getMatch(job)?.language);
  const docs = (
    <section key="docs" className="card card-pad">
      <SectionHead title={cvHome === "docs" ? "CV yang dikirim" : "CV di Google Docs"} sub={job.cv_doc_url ? "Tab sendiri di Google Docs. Tab lama nggak ditimpa." : undefined} />
      <div className="mt-4"><CvDocForm jobId={job.id} url={job.cv_doc_url} label={job.cv_doc_label} docUrl={docHome((await getConfig("tailoring")).cvDocUrl)?.url ?? ""} /></div>
    </section>
  );
  const made = <MadeCv key="made" jobId={job.id} doc={cvDoc} tailoring={tailoring} second={cvHome === "docs"} lang={lang} old={oldCvs} />;
  return (
    <div className="min-w-0 space-y-3.5">
      {cvHome === "docs" ? [docs, made] : [made, docs]}
      <Letter jobId={job.id} doc={letter} tailoring={tailoring} old={oldLetters} />
    </div>
  );
}

const PdfLink = ({ doc }: { doc: DocumentRow }) => {
  const href = fileHref(doc.pdf_path, true);
  // `download`: without it the browser takes this for leaving the page, and asks about unsaved text.
  return href ? <a className="btn" href={href} download><Download aria-hidden className="size-3.5" /> Unduh PDF</a> : (
    <span className="flex flex-wrap items-center gap-2">
      <span className="text-[13px] text-muted-foreground">PDF-nya belum jadi</span>
      {/* The task that makes it can fail or be cancelled. While it still runs, this starts no second one. */}
      <TaskButton type="render_cv" payload={{ docId: doc.id }}>Bikin PDF</TaskButton>
    </span>
  );
};

/** What "Bikin ulang" left behind: each version keeps its own PDF. */
function OldVersions({ docs }: { docs: DocumentRow[] }) {
  if (!docs.length) return null;
  return (
    <details>
      <summary className="cursor-pointer text-[14px] font-medium">Versi sebelumnya ({docs.length})</summary>
      <ul className="mt-2 space-y-1.5 text-[14px]">
        {docs.map((d) => {
          const href = fileHref(d.pdf_path);
          const made = new Date(d.created_at).toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
          return <li key={d.id}>{href ? <a className="underline underline-offset-2" href={href} target="_blank" rel="noreferrer">{made}</a> : `${made}, PDF-nya nggak ada`}</li>;
        })}
      </ul>
    </details>
  );
}

function MadeCv({ jobId, doc, tailoring, second, lang, old }: { jobId: number; doc?: DocumentRow; tailoring: boolean; second: boolean; lang: "en" | "id"; old: DocumentRow[] }) {
  if (!doc) {
    return (
      <section className="card card-pad">
        <SectionHead title={second ? "Atau bikin CV di TrackJob" : "CV buat loker ini"} sub="AI milih dan nyusun ulang isi CV utama lo buat loker ini. Nggak nambah klaim baru." />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-muted px-[18px] py-4">
          <p className="text-[15px] font-medium text-[#45413f]">{tailoring ? "CV dan suratnya lagi dibikin" : "Belum ada CV buat loker ini"}</p>
          {!tailoring && <TaskButton type="tailor" payload={{ jobId }} className={second ? "btn" : "btn btn-primary"}>Bikin CV dan surat</TaskButton>}
        </div>
      </section>
    );
  }
  const content = safeJson(doc.content);
  const cv2 = isCv2(content) ? cv2Schema.safeParse(content) : null;
  const report = readCv2Report(doc.changes_json);
  const cv = cv2 ? null : cvSchema.safeParse(content);
  const changes = docChanges(doc.changes_json);
  const save = async (text: string) => {
    "use server";
    return saveDocument(doc.id, text);
  };
  return (
    <section className="card card-pad space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHead title={second ? "CV buatan TrackJob" : "CV buat loker ini"} />
        <div className="flex flex-wrap gap-2">
          <TaskButton type="tailor" payload={{ jobId }} className="btn" confirm="Bikin versi baru? Versi yang udah lo ubah tetap kesimpan.">
            <RefreshCw aria-hidden className={`size-3.5 ${tailoring ? "animate-spin" : ""}`} /> {tailoring ? "Lagi dibikin…" : "Bikin ulang"}
          </TaskButton>
          <PdfLink doc={doc} />
        </div>
      </div>
      {report && <CoverageReport report={report} cv={cv2?.success ? cv2.data : null} />}
      {!report && changes.length > 0 && <Points tone="gray" title="Yang diubah dari CV utama lo" items={changes} />}
      {cv2?.success && (
        <>
          <Preview html={renderCv2Html(cv2.data)} />
          <details>
            <summary className="cursor-pointer text-[14px] font-medium">Ubah CV ini (JSON)</summary>
            <p className="mt-2 text-[13px] text-muted-foreground">Kalau disimpan, PDF-nya dibikin ulang dan syaratnya dicek lagi. Kalimat yang mau lo pakai di semua CV taruh di content library portfolio lo.</p>
            <div className="mt-2"><TextDocEditor version={doc.created_at} label="Isi CV dalam JSON" initial={JSON.stringify(cv2.data, null, 2)} onSave={save} /></div>
          </details>
        </>
      )}
      {cv?.success && (
        <>
          <Preview html={renderCvHtml(cv.data, lang)} />
          <details>
            <summary className="cursor-pointer text-[14px] font-medium">Ubah CV ini</summary>
            <div className="mt-3">
              <CvEditor version={doc.created_at} initial={cv.data} saveLabel="Simpan dan bikin PDF" onSave={save} />
              <p className="mt-2 text-[13px] text-muted-foreground">Nemu kalimat yang lebih bagus dari CV utama lo? Salin juga ke Profil, biar CV berikutnya ikut pakai.</p>
            </div>
          </details>
        </>
      )}
      {!cv2?.success && !cv?.success && <p className="text-[14px] text-destructive">Isi CV-nya nggak kebaca. Klik Bikin ulang.</p>}
      <OldVersions docs={old} />
    </section>
  );
}

const Preview = ({ html }: { html: string }) => <iframe sandbox="" srcDoc={html} className="h-[640px] w-full rounded-[14px] border border-border bg-white max-md:h-[420px]" title="Pratinjau CV" />;

function Letter({ jobId, doc, tailoring, old }: { jobId: number; doc?: DocumentRow; tailoring: boolean; old: DocumentRow[] }) {
  return (
    <section className="card card-pad">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHead title="Surat lamaran" sub="Dikirim cuma kalau form-nya minta" />
        {doc && <PdfLink doc={doc} />}
      </div>
      <div className="mt-4">
        {doc ? (
          <TextDocEditor
            version={doc.created_at}
            initial={doc.content}
            onSave={async (text) => {
              "use server";
              return saveDocument(doc.id, text);
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-muted px-[18px] py-4">
            <p className="text-[15px] font-medium text-[#45413f]">{tailoring ? "Suratnya lagi dibikin bareng CV" : "Belum ada surat buat loker ini"}</p>
            {!tailoring && <TaskButton type="tailor" payload={{ jobId }} className="btn">Bikin bareng CV</TaskButton>}
          </div>
        )}
      </div>
      {old.length > 0 && <div className="mt-4"><OldVersions docs={old} /></div>}
    </section>
  );
}
