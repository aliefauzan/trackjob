/**
 * CV links can come from an AI answer that was shaped by a job ad, so only web and mail
 * addresses become links. "linkedin.com/in/x" gets https://. Anything else ("javascript:…") is null.
 */
export function safeHref(url: string): string | null {
  const u = url.trim();
  // Browsers ignore control characters inside a scheme ("java\nscript:"), so refuse them outright.
  if (!u || /[\u0000-\u001f\u007f]/.test(u)) return null;
  if (/^(https?:\/\/|mailto:)/i.test(u)) return u;
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(u) || u.startsWith("//") || !/^[\w-]+(\.[\w-]+)+/.test(u)) return null;
  return `https://${u}`;
}

/** A profile link as people type it ("github.com/x") with https:// in front. Text that is no web address stays as it is. */
export function fullLink(url: string): string {
  return safeHref(url) ?? url.trim();
}
