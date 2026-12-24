"use client";

import { Clock, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" className="btn" disabled={pending} onClick={() => start(() => router.refresh())}>
      {pending ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Clock aria-hidden className="size-3.5" />} Cek lagi
    </button>
  );
}
