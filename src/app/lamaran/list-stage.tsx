"use client";

import { useOptimistic, useState, useTransition } from "react";
import { setJobStage } from "@/app/actions";
import { SentDialog, type ApplyJob } from "@/components/apply-button";
import type { Stage } from "@/lib/types";
import { StagePicker } from "./stage-picker";

/** The stage chip in the list: also the way to change it. */
export function ListStage({ job, stage }: { job: ApplyJob; stage: Stage }) {
  const [shown, setShown] = useOptimistic(stage);
  const [pending, start] = useTransition();
  const [sending, setSending] = useState(false);
  return (
    <>
      <StagePicker
        look="chip"
        stage={shown}
        disabled={pending}
        label={`Tahap ${job.title} di ${job.company}`}
        onPick={(to) => {
          if (to === stage) return;
          if (stage === "ready" && to === "applied") return setSending(true);
          start(async () => {
            setShown(to);
            await setJobStage(job.id, to);
          });
        }}
      />
      {sending && <SentDialog job={job} open onClose={() => setSending(false)} />}
    </>
  );
}
