function firstHeaderValue(value: string | null) {
  return value?.split(",", 1)[0]?.trim() || null;
}

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

export function requestOrigin(request: Request) {
  const requestUrl = new URL(request.url);
  const host = firstHeaderValue(request.headers.get("x-forwarded-host"))
    ?? firstHeaderValue(request.headers.get("host"));

  // Local browsing keeps its own origin so the OAuth PKCE cookie and callback share a host.
  const configured = process.env.TRACKJOB_APP_URL?.trim();
  if (configured && !(host && LOOPBACK.test(host))) {
    try {
      return new URL(configured).origin;
    } catch {
      throw new Error("TRACKJOB_APP_URL must be a valid absolute URL.");
    }
  }

  const forwardedProtocol = firstHeaderValue(request.headers.get("x-forwarded-proto"));
  const protocol = forwardedProtocol === "http" || forwardedProtocol === "https"
    ? forwardedProtocol
    : requestUrl.protocol.slice(0, -1);

  if (!host) return requestUrl.origin;
  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return requestUrl.origin;
  }
}
