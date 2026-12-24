/**
 * Repairs for text that job boards send broken.
 *
 * Mojibake: UTF-8 bytes that were decoded as Latin-1 somewhere upstream, so "’" (E2 80 99)
 * arrives as "â" + two invisible control characters, and "—" as "â\u0080\u0094". Each run of
 * such characters is turned back into its bytes and decoded as UTF-8; a run that does not
 * decode cleanly is left as it was, so real accented text ("São Paulo") is never touched.
 */

const MOJIBAKE_RUN = /[Â-ô][\u0080-¿]{1,3}/g;

export function fixMojibake(s: string): string;
export function fixMojibake(s: string | null): string | null;
export function fixMojibake(s: string | null): string | null {
  if (!s || !/[Â-ô][\u0080-¿]/.test(s)) return s;
  return s.replace(MOJIBAKE_RUN, (run) => {
    const decoded = Buffer.from(run, "latin1").toString("utf8");
    // A clean decode is one character, never the replacement mark.
    return decoded.length === 1 || (decoded.length === 2 && /[\ud800-\udbff]/.test(decoded[0])) ? (decoded.includes("�") ? run : decoded) : run;
  });
}

/** HTML whose character codes were escaped twice ("&amp;#xa;", "&amp;#8211;"): readers saw "&#8211;" as text. */
export const fixDoubleEntities = (html: string) => html.replace(/&amp;(?=#(?:\d+|x[0-9a-f]+);)/gi, "&");
