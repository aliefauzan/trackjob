import { ExternalLink } from "lucide-react";
import { saveMasterCv } from "@/app/actions";
import { CvEditor } from "@/components/cv-editor";
import { Card, PageHeader, timeAgo } from "@/components/ui";
import { renderCvHtml } from "@/lib/cv/render";
import * as repo from "@/lib/repo";
import { getConfig, getProfile } from "@/lib/settings";
import { cvDocLink, CV_MASTER_DATA_PATH } from "@/lib/cv/master-docs";
import { ApplicantForm, CvUpload, SyncFromDocs } from "./forms";

export const metadata = { title: "Profile & CV" };

export default async function ProfilePage() {
  const [profile, applicant, tasks] = await Promise.all([getProfile(), getConfig("applicant"), repo.listTasks(100)]);
  const parsing = tasks.some((task) => task.type === "parse_cv" && ["queued", "running"].includes(task.status));

  return (
    <>
      <PageHeader
        title="Profile & CV"
        subtitle="Your master CV is the single source of truth. Every tailored CV is built only from what's here — nothing gets invented."
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 [&>*]:min-w-0">
        <div className="space-y-6 lg:col-span-2">
          {CV_MASTER_DATA_PATH && (
            <Card title="Source: CV Google Doc">
              <p className="mb-3 text-[13px] text-muted-foreground">
                Your CV Google Doc is built from <code className="text-[12px]">{CV_MASTER_DATA_PATH.split("/").pop()}</code>, the same file behind its
                Master v2 tab. Sync after you change that file, so tailored CVs use the same verified bullets. Headline and summary here are kept;
                blank Applicant details are filled from the CV.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <SyncFromDocs primary />
                {cvDocLink() && (
                  <a href={cvDocLink()} target="_blank" rel="noreferrer" className="link inline-flex items-center gap-1 text-[13px]">
                    Open the Master v2 tab in Google Docs <ExternalLink aria-hidden className="size-3" />
                  </a>
                )}
              </div>
            </Card>
          )}
          {!profile.cv && (
            <Card title="Add your master CV">
              <CvUpload parsing={parsing} />
            </Card>
          )}
          {profile.cv && (
            <>
              <Card title={`Master CV · updated ${timeAgo(profile.updatedAt)}`}>
                <p className="mb-4 text-xs text-zinc-500">
                  Tip: make this your <em>long</em> version — every project, every bullet, every skill. Tailoring trims it per job; it can&apos;t add what isn&apos;t here.
                </p>
                <CvEditor
                  key={profile.updatedAt ?? "cv"}
                  saveLabel="Save CV"
                  initial={profile.cv}
                  onSave={async (json) => {
                    "use server";
                    return saveMasterCv(json);
                  }}
                />
              </Card>
              <Card title="Preview">
                <iframe srcDoc={renderCvHtml(profile.cv)} className="h-[720px] w-full rounded-lg border border-zinc-200 bg-white" title="Master CV preview" />
              </Card>
              <Card title="Or replace it from a PDF or text">
                <p className="mb-3 text-[13px] text-muted-foreground">Your AI assistant reads the file and overwrites the master CV above.</p>
                <CvUpload parsing={parsing} />
              </Card>
            </>
          )}
        </div>
        <div id="applicant">
          <Card title="Applicant details">
            <p className="mb-4 text-xs text-zinc-500">Used to fill application forms and as your contact info on generated documents.</p>
            <ApplicantForm initial={applicant} />
          </Card>
        </div>
      </div>
    </>
  );
}
