import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { addManualJob } from "@/app/actions";
import { Card, PageHeader } from "@/components/ui";
import { STAGE_LABEL, STAGES } from "@/lib/types";

export default function NewJobPage() {
  return (
    <>
      <PageHeader
        title="Add a job manually"
        subtitle="For roles found elsewhere (referrals, company sites, JobStreet…). Track and tailor them like any other."
        actions={<Link href="/jobs" className="btn btn-ghost"><ArrowLeft className="size-3.5" /> Discover</Link>}
      />
      <Card>
        <form action={addManualJob} className="grid max-w-2xl gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label">Job title *</label>
              <input name="title" required className="input" />
            </div>
            <div>
              <label className="label">Company *</label>
              <input name="company" required className="input" />
            </div>
            <div>
              <label className="label">Location</label>
              <input name="location" className="input" />
            </div>
            <div>
              <label className="label">Job URL</label>
              <input name="url" type="url" className="input" />
            </div>
          </div>
          <div>
            <label className="label">Job description (paste it — used for scoring, tailoring and prep)</label>
            <textarea name="description" rows={12} className="input font-mono text-xs" />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <label className="label">Current stage</label>
              <select name="stage" defaultValue="new" className="input w-auto">
                {STAGES.map((s) => (
                  <option key={s} value={s}>
                    {STAGE_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>
            <label className="mt-5 flex items-center gap-2 text-sm">
              <input type="checkbox" name="score" defaultChecked /> Score against my CV
            </label>
          </div>
          <div>
            <button className="btn btn-primary">Add job</button>
          </div>
        </form>
      </Card>
    </>
  );
}
