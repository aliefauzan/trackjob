import { z } from "zod";
import type { HuntOptions } from "./run";

/** `--within` values a Run button may send: a window name or 1..168 hours. */
export const withinSchema = z.string().refine(
  (w) => ["day", "week", "month", "any"].includes(w) || (/^\d+h$/.test(w) && Number(w.slice(0, -1)) >= 1 && Number(w.slice(0, -1)) <= 168),
  "within must be day, week, month, any, or 1h..168h",
);

/** Options the API accepts. Strict: CLI-only flags such as `scrapeExtra` are rejected. */
export const huntOptionsSchema = z
  .object({
    within: withinSchema.optional(),
    top: z.number().int().min(1).max(50).optional(),
    score: z.boolean().optional(),
    refilter: z.boolean().optional(),
  })
  .strict();

/** Rebuilds options from the known keys of an untrusted task payload; anything invalid is dropped. */
export function pickHuntOptions(raw: unknown): Partial<Omit<HuntOptions, "scrapeExtra">> {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Partial<Omit<HuntOptions, "scrapeExtra">> = {};
  if (withinSchema.safeParse(o.within).success) out.within = o.within as string;
  if (Number.isInteger(o.top) && (o.top as number) >= 1 && (o.top as number) <= 50) out.top = o.top as number;
  if (typeof o.score === "boolean") out.score = o.score;
  if (typeof o.refilter === "boolean") out.refilter = o.refilter;
  return out;
}
