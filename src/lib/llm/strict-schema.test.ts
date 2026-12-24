import { describe, expect, it } from "vitest";
import { z } from "zod";
import { cv2Schema } from "../cv/cv2";
import { suggestionSchema } from "../onboarding";
import { outreachDraftSchema } from "../outreach";
import { cvSchema, matchSchema, prepSchema, tailorSchema } from "../types";
import { cv2Revision, cv2TailorSchema, messageSchema } from "./prompts";
import { dropNulls, toStrictSchema } from "./strict-schema";

type Json = Record<string, unknown>;
const jsonOf = (schema: z.ZodType) => z.toJSONSchema(schema, { io: "output", target: "draft-7" }) as Json;

/** Every schema node, walking only real schema positions (a property may itself be called "const" or "type"). */
function* nodes(node: unknown): Generator<Json> {
  if (!node || typeof node !== "object") return;
  const s = node as Json;
  yield s;
  for (const p of Object.values((s.properties as Json) ?? {})) yield* nodes(p);
  for (const key of ["anyOf", "oneOf", "allOf"]) for (const b of (s[key] as unknown[]) ?? []) yield* nodes(b);
  if (s.items) yield* nodes(s.items);
}

describe("toStrictSchema", () => {
  const s = z.object({ a: z.string(), b: z.number().optional(), c: z.array(z.object({ d: z.string().optional() })) });

  it("requires every property and lets the optional ones be null", () => {
    const json = jsonOf(s);
    const strict = toStrictSchema(json);
    expect(strict.required).toEqual(["a", "b", "c"]);
    expect(strict.additionalProperties).toBe(false);
    expect(s.parse(dropNulls({ a: "x", b: null, c: [{ d: null }] }, json))).toEqual({ a: "x", c: [{}] });
  });

  it("does not change the schema it was given", () => {
    const json = jsonOf(s);
    const before = structuredClone(json);
    toStrictSchema(json);
    expect(json).toEqual(before);
  });

  it("handles properties named like schema keywords", () => {
    const odd = z.object({ default: z.string(), const: z.number().optional(), oneOf: z.string() });
    const strict = toStrictSchema(jsonOf(odd));
    expect(Object.keys(strict.properties as Json)).toEqual(["default", "const", "oneOf"]);
    expect(strict.required).toEqual(["default", "const", "oneOf"]);
  });

  it.each(Object.entries({ cvSchema, matchSchema, tailorSchema, prepSchema, cv2TailorSchema, cv2Revision, suggestionSchema, messageSchema, outreachDraftSchema }))(
    "makes %s acceptable to strict mode",
    (_name, schema) => {
      const all = [...nodes(toStrictSchema(jsonOf(schema)))];
      for (const n of all) {
        for (const key of ["oneOf", "const", "default", "$schema", "$ref"]) expect(n).not.toHaveProperty([key]);
        if (n.type === "object") {
          expect(n.additionalProperties).toBe(false);
          expect(n.required).toEqual(Object.keys(n.properties as Json));
        }
      }
      expect(all.some((n) => n.type === "object")).toBe(true);
    },
  );
});

describe("dropNulls", () => {
  it("keeps a null that the schema itself allows", () => {
    const s = z.object({ email: z.object({ to: z.string(), cc: z.string().optional() }).nullable(), note: z.string().nullable() });
    const json = jsonOf(s);
    expect(dropNulls({ email: null, note: null }, json)).toEqual({ email: null, note: null });
    expect(dropNulls({ email: { to: "a", cc: null }, note: "x" }, json)).toEqual({ email: { to: "a" }, note: "x" });
  });

  it("cleans the right branch of the CV section union", () => {
    const cv = {
      meta: { layout: null, lang: "en", fileName: "A_CV", role: null },
      header: { name: "A", headline: null, contacts: [{ text: "x", url: null }], summary: null },
      sections: [
        { title: "Summary", type: "text", text: "Hi" },
        { title: "Work", type: "entries", items: [{ title: "Dev", org: null, date: "2026", meta: null, link: null, bullets: ["b"], stack: null }] },
        { title: "Awards", type: "list", items: ["x"], columns: null },
      ],
    };
    expect(cv2Schema.parse(dropNulls(cv, jsonOf(cv2Schema)))).toEqual({
      meta: { lang: "en", fileName: "A_CV" },
      header: { name: "A", contacts: [{ text: "x" }] },
      sections: [
        { title: "Summary", type: "text", text: "Hi" },
        { title: "Work", type: "entries", items: [{ title: "Dev", date: "2026", bullets: ["b"] }] },
        { title: "Awards", type: "list", items: ["x"] },
      ],
    });
  });

  it("leaves a null in a required field for Zod to reject", () => {
    const s = z.object({ a: z.string() });
    expect(s.safeParse(dropNulls({ a: null }, jsonOf(s))).success).toBe(false);
  });
});
