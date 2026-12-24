/**
 * OpenAI's strict mode accepts only part of JSON Schema: every object lists all its
 * properties as required and allows no others, and `oneOf`, `const` and `default` do not
 * exist. `toStrictSchema` rewrites a Zod schema that way; an optional property becomes
 * "or null". `dropNulls` takes those nulls out of the answer again.
 */

type Schema = Record<string, unknown>;
const asSchema = (v: unknown): Schema => (v && typeof v === "object" ? (v as Schema) : {});
const branches = (s: Schema): Schema[] => ((s.anyOf ?? s.oneOf ?? []) as unknown[]).map(asSchema);

export function toStrictSchema(schema: Schema): Schema {
  const { $schema, default: _default, oneOf, const: constant, ...out } = schema;
  void $schema;
  void _default;
  if ("const" in schema) out.enum = [constant];
  if (oneOf) out.anyOf = oneOf;
  for (const key of ["anyOf", "allOf"]) if (out[key]) out[key] = (out[key] as unknown[]).map((b) => toStrictSchema(asSchema(b)));
  if (out.items) out.items = toStrictSchema(asSchema(out.items));
  if (out.properties) {
    const required = new Set((out.required ?? []) as string[]);
    const entries = Object.entries(asSchema(out.properties)).map(([name, value]) => {
      const strict = toStrictSchema(asSchema(value));
      return [name, required.has(name) ? strict : { anyOf: [strict, { type: "null" }] }] as const;
    });
    out.properties = Object.fromEntries(entries);
    out.required = entries.map(([name]) => name);
    out.additionalProperties = false;
  }
  return out;
}

/** Removes the nulls that stand for "left out", using the original (not strict) schema. */
export function dropNulls(value: unknown, schema: Schema): unknown {
  const options = branches(schema);
  if (options.length) {
    const branch = options.find((b) => fits(value, b));
    return branch ? dropNulls(value, branch) : value;
  }
  if (Array.isArray(value)) return value.map((v) => dropNulls(v, asSchema(schema.items)));
  if (!value || typeof value !== "object" || !schema.properties) return value;
  const props = asSchema(schema.properties);
  const required = new Set((schema.required ?? []) as string[]);
  return Object.fromEntries(
    Object.entries(value)
      .filter(([name, v]) => !(v === null && name in props && !required.has(name)))
      .map(([name, v]) => [name, dropNulls(v, asSchema(props[name]))]),
  );
}

/** Does this branch describe the value: same JSON type, and every fixed property (`type: "list"`) equal? */
function fits(value: unknown, schema: Schema): boolean {
  if (schema.type === "null" || value === null) return schema.type === "null" && value === null;
  if (Array.isArray(value)) return schema.type === "array";
  if (typeof value !== "object") return schema.type !== "object" && schema.type !== "array";
  if (schema.type !== "object") return false;
  return Object.entries(asSchema(schema.properties)).every(([name, p]) => !("const" in asSchema(p)) || asSchema(p).const === (value as Schema)[name]);
}
