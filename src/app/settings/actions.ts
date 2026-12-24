"use server";

import { revalidatePath } from "next/cache";
import { skipStaleJobs } from "@/lib/stale-jobs";

export async function skipStale() {
  try {
    const skipped = await skipStaleJobs();
    revalidatePath("/", "layout");
    return { ok: true as const, skipped };
  } catch {
    return { ok: false as const, error: "Gagal ngelewatin loker lama. Nggak ada yang berubah." };
  }
}
