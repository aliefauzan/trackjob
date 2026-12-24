/**
 * True for a request that can change something and that another website made the browser send. On your own computer the
 * proxy signs in every visitor by itself, so the cookie rules of the browser do not stop such a request: any page that is
 * open next to TrackJob could start a hunt. Tools without a browser (curl) send neither header and are let through.
 */
export function crossSiteWrite(request: Pick<Request, "method" | "headers">): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) return false;
  // The browser sets this one itself; a page cannot change it. "same-site" is another port on this computer.
  const site = request.headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  const origin = request.headers.get("origin");
  if (!origin) return false;
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))?.split(",", 1)[0].trim().toLowerCase();
  try {
    return new URL(origin).host !== host;
  } catch {
    return true; // "null": a sandboxed frame or a local file.
  }
}
