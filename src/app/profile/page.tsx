import { saveMasterCv } from "@/app/actions";
import { CvEditor } from "@/components/cv-editor";
import { Card, PageHeader, timeAgo } from "@/components/ui";
import { renderCvHtml } from "@/lib/cv/render";
import * as repo from "@/lib/repo";
import { getConfig, getProfile } from "@/lib/settings";
import { ApplicantForm, CvUpload } from "./forms";

export default async function ProfilePage() {
  const [profile, applicant, tasks] = await Promise.all([getProfile(), getConfig("applicant"), repo.listTasks(100)]);
  const parsing = tasks.some((task) => task.type === "parse_cv" && ["queued", "running"].includes(task.status));

  return (
    <>
      <PageHeader
        title="Profile & CV"
        subtitle="Your master CV is the single source of truth. Every tailored CV is built only from what's here — nothing gets invented."
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={profile.cv ? "Replace master CV" : "Add your master CV"}>
            <CvUpload parsing={parsing} />
          </Card>
          {profile.cv && (
            <>
              <Card title={`Master CV · updated ${timeAgo(profile.updatedAt)}`}>
                <p className="mb-4 text-xs text-zinc-500">
                  Tip: make this your <em>long</em> version — every project, every bullet, every skill. Tailoring trims it per job; it can&apos;t add what isn&apos;t here.
                </p>
                <CvEditor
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
