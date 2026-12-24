/**
 * Flags of a script: the ones that take a value, and the switches. A wrong flag is an error: "--dry-run" instead of
 * "--dry" must not change anything, and must not look like a run that did what was asked.
 */
export function readFlags(argv: string[], known: { values?: string[]; switches?: string[] }): Record<string, string> {
  const { values = [], switches = [] } = known;
  const out: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") continue; // pnpm passes it on
    if (switches.includes(a)) out[a] = "true";
    else if (values.includes(a)) {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} needs a value`);
      out[a] = v;
    } else throw new Error(`Unknown flag: ${a}. ${[...values, ...switches].length ? `Flags: ${[...values, ...switches].join(", ")}` : "This command takes no flags."}`);
  }
  return out;
}

/** The whole number of a flag, or `fallback` when the flag is not there. */
export function wholeNumber(flags: Record<string, string>, name: string, fallback: number, min = 1): number {
  const raw = flags[name];
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min) throw new Error(`${name} must be a whole number, ${min} or more`);
  return n;
}
