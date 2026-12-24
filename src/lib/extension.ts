import { z } from "zod";
import { getCurrentUser } from "./auth";
import type { Stage } from "./types";

/**
 * Shared bits for the /api/extension/* routes used by the TrackJob browser
 * extension (extension/ at the repo root). The extension calls them from its
 * service worker with the user's normal session cookie.
 */

export const EXTENSION_HEADER = "x-trackjob-extension";

/** Jobs the extension offers in its picker, in this order: the ones you're about to apply to or just did. */
export const EXTENSION_JOB_STAGES: Stage[] = ["ready", "shortlisted", "applied", "screening"];

/** Stages from which "Mark as applied" moves a job forward (never backwards from screening/offer). */
export const PRE_APPLY_STAGES: Stage[] = ["new", "shortlisted", "ready"];

/**
 * Reject anything that isn't the extension. The custom header forces a CORS
 * preflight for cross-site page scripts (which we never answer), and the session
 * cookie is SameSite=Lax, so a random website can't drive these endpoints.
 */
export function extensionRequestError(req: Request): string | null {
  if (req.headers.get(EXTENSION_HEADER) !== "1") return "Not an extension request.";
  const origin = req.headers.get("origin");
  if (origin && !/^(chrome|moz)-extension:\/\//.test(origin)) return "Origin not allowed.";
  return null;
}

/** Guard + auth for every extension route. Returns a Response to send back, or null to continue. */
export async function guardExtension(req: Request): Promise<Response | null> {
  const error = extensionRequestError(req);
  if (error) return Response.json({ error }, { status: 403 });
  if (!(await getCurrentUser())) return Response.json({ error: "Masuk ke TrackJob dulu." }, { status: 401 });
  return null;
}

export const answersRequestSchema = z.object({
  questions: z.array(z.string().trim().min(1).max(500)).max(200),
});

export const appliedRequestSchema = z.object({
  jobId: z.number().int().positive(),
});

export const learnRequestSchema = z.object({
  items: z
    .array(
      z.object({
        question: z.string().trim().min(1).max(500),
        answer: z.string().max(5000),
        previous: z.string().max(5000).optional(),
      }),
    )
    .min(1)
    .max(100),
  company: z.string().max(200).optional(),
});
