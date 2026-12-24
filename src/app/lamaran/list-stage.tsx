"use client";

import { unstable_rethrow } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { setJobStage } from "@/app/actions";
import { NOT_SAVED, SentDialog, type ApplyJob } from "@/components/apply-button";
import type { Stage } from "@/lib/types";
import { StagePicker } from "./stage-picker";

/** The stage chip in the list: also the way to change it. */
export function ListStage({ job, stage }: { job: ApplyJob; stage: Stage }) {
  const [shown, setShown] = useOptimistic(stage);
  const [pending, start] = useTransition();
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState("");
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
          setProblem("");
          start(async () => {
            setShown(to);
            try {
              await setJobStage(job.id, to);
            } catch (e) {
              unstable_rethrow(e);
              setProblem(NOT_SAVED);
            }
          });
        }}
      />
      <span role="alert" className="mt-1 block text-[13px] leading-[18px] text-destructive empty:hidden">{problem}</span>
      {sending && <SentDialog job={job} onClose={() => setSending(false)} />}
    </>
  );
}
