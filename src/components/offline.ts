import { unstable_rethrow } from "next/navigation";

export const OFFLINE = "TrackJob nggak bisa dihubungi. Cek dia masih jalan, lalu coba lagi.";

/**
 * Awaits a server action that may not reach the server. Without this, a lost connection replaces the
 * whole page with the error page, and with it everything the user typed. A redirect still goes through.
 */
export async function reach<T>(work: Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await work;
  } catch (e) {
    unstable_rethrow(e);
    return { ok: false, error: OFFLINE };
  }
}

/** The message of an answer from `reach`, or null when it went well. For actions that return nothing. */
export const reachError = (res: unknown): string | null =>
  res && typeof res === "object" && "ok" in res && res.ok === false && "error" in res ? String(res.error) : null;
