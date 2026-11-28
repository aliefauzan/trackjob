/**
 * Turn a `next` redirect target from the request into a same-origin path, or "/".
 * Blocks open redirects such as "//evil.com", "/\evil.com" and "https://evil.com":
 * the value is resolved with the same URL parser that builds the redirect, then its origin is checked.
 */
export function safeNext(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  const base = "http://trackjob.invalid";
  try {
    const target = new URL(value, base);
    if (target.origin !== base) return "/";
    // Normalising can turn "/.//evil.com" into "//evil.com": check the output too.
    const out = `${target.pathname}${target.search}${target.hash}`;
    if (out.startsWith("//") || out.includes("\\") || new URL(out, base).origin !== base) return "/";
    return out;
  } catch {
    return "/";
  }
}
