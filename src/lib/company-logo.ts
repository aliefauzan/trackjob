/** Pure rules for company logos, shared by the pages, the job sources and the logo finder. */

/** Stand-in pictures that job sites use for a company without a logo. */
const PLACEHOLDER = /static\.licdn\.com\/|default-company-logo|ghost[-_]?company|no[-_]?logo|placeholder/i;

/** Services that guess a logo from a name or a web address. They are wrong often enough to show the badge of somebody else. */
const GUESSED = /\/\/(logo\.freehire\.me|logo\.clearbit\.com|img\.logo\.dev|cdn\.brandfetch\.io|icons\.duckduckgo\.com|(www\.)?google\.com\/s2|t\d\.gstatic\.com\/favicon)/i;

/** The address when it is a real logo, else null. */
export function usableLogo(url: string | null | undefined): string | null {
  const u = url?.trim();
  return u && /^https?:\/\//i.test(u) && !PLACEHOLDER.test(u) && !GUESSED.test(u) ? u : null;
}

/** Names that many employers hide behind: a logo found for one of them would be wrong for the others. */
const ANONYMOUS = /^(pengiklan anonim|private advertiser|perusahaan rahasia|undisclosed|confident|rahasia|stealth|anonym|unknown|tidak disebutkan|n\/?a$)/i;
const LEGAL = /\b(pt|cv|tbk|persero|inc|llc|ltd|limited|pte|pvt|private|sdn|bhd|corp|corporation|gmbh|plc|co)\b/g;

/** The plain name: without notes in brackets, and the first of "TikTok / ByteDance". */
function plainName(company: string): string {
  return company.replace(/\([^)]*\)/g, " ").split(/\s+\/\s+/)[0].replace(/\s+/g, " ").replace(/^[\s,.-]+|[\s,-]+$/g, "");
}

/** Same key = same company: "PT. Visa Indonesia" and "Visa Indonesia, PT". "" when the name says nothing about who it is. */
export function companyKey(company: string): string {
  const name = plainName(company);
  // "@hiresflow" is a person who posted, "jobleads.com" is the site that the ad was found on.
  if (!name || ANONYMOUS.test(name) || name.startsWith("@") || /^[\w-]+(\.[\w-]+)+$/.test(name)) return "";
  const words = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N} ]/gu, " ");
  const key = words.replace(LEGAL, " ").replace(/\s+/g, "");
  return key || words.replace(/\s+/g, "");
}
