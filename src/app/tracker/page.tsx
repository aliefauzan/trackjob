import { Board } from "./board";
import { PageHeader } from "@/components/ui";
import * as repo from "@/lib/repo";
import { getConfig } from "@/lib/settings";
import { TRACKER_STAGES } from "@/lib/types";

export default async function TrackerPage() {
  const [jobs, automation] = await Promise.all([
    repo.listJobs({ stages: [...TRACKER_STAGES, "withdrawn"], sort: "recent", limit: 1000 }),
    getConfig("automation"),
  ]);
  const cards = await Promise.all(jobs.map(async (j) => ({
    id: j.id,
    title: j.title,
    company: j.company,
    logo: j.company_logo,
    stage: j.stage,
    score: j.score,
    stageUpdatedAt: j.stage_updated_at,
    appliedAt: j.applied_at,
    interviewAt: j.interview_at,
    nextActionAt: j.next_action_at,
    hasPrep: !!(await repo.latestPrep(j.id)),
  })));
  return (
    <>
      <PageHeader title="Tracker" subtitle="Drag cards between columns as your applications progress. Moving into an interview stage auto-builds a prep pack." />
      <Board cards={cards} stages={TRACKER_STAGES} followUpDays={automation.followUpAfterDays} />
    </>
  );
}
