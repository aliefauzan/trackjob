"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { retryTask } from "./actions";

export function RetryButton({ taskId, label }: { taskId: number; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex flex-col">
      <button type="button" className="btn" aria-label={label} disabled={pending} onClick={() => start(async () => {
        const res = await retryTask(taskId).catch(() => ({ ok: false as const, error: "TrackJob nggak jawab. Coba lagi." }));
        setError(res.ok ? "" : res.error);
        dispatchEvent(new Event("trackjob:tasks"));
        router.refresh();
      })}>
        {pending && <Loader2 aria-hidden className="size-3.5 animate-spin" />} Coba lagi
      </button>
      {error && <span role="alert" className="mt-1 max-w-xs text-[13px] text-destructive">{error}</span>}
    </span>
  );
}
