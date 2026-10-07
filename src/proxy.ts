import { createRemoteJWKSet, jwtVerify } from "jose";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Second lock behind Cloudflare Access.
 *
 * Requests from this machine (http://localhost:…) pass straight through.
 * Anything that arrives through Cloudflare Tunnel must carry a valid Cloudflare
 * Access JWT for this app — so even a misconfigured Access policy can't expose
 * your CV, applications and LinkedIn session to the internet.
 *
 * Configure in .env.local:
 *   CF_ACCESS_TEAM_DOMAIN=yourteam.cloudflareaccess.com
 *   CF_ACCESS_AUD=<Application Audience (AUD) tag from the Access app>
 *   CF_ACCESS_ALLOWED_EMAILS=you@example.com   (optional, comma-separated)
 */

const TEAM = process.env.CF_ACCESS_TEAM_DOMAIN?.replace(/^https?:\/\//, "").replace(/\/$/, "");
const AUD = process.env.CF_ACCESS_AUD;
const ALLOWED = (process.env.CF_ACCESS_ALLOWED_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

const jwks = TEAM ? createRemoteJWKSet(new URL(`https://${TEAM}/cdn-cgi/access/certs`)) : null;

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

function isRemote(req: NextRequest) {
  // cloudflared adds these; a direct local browser never sends them.
  if (req.headers.has("cf-ray") || req.headers.has("cf-connecting-ip")) return true;
  return !LOCAL_HOST.test(req.headers.get("host") ?? "");
}

function deny(status: number, message: string) {
  return new NextResponse(message, { status, headers: { "content-type": "text/plain; charset=utf-8" } });
}

export async function proxy(req: NextRequest) {
  if (!isRemote(req)) return NextResponse.next();

  if (!TEAM || !AUD || !jwks) {
    return deny(403, "Remote access is disabled: set CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD in .env.local.");
  }

  const token = req.headers.get("cf-access-jwt-assertion") ?? req.cookies.get("CF_Authorization")?.value;
  if (!token) return deny(401, "Missing Cloudflare Access token.");

  try {
    const { payload } = await jwtVerify(token, jwks, { issuer: `https://${TEAM}`, audience: AUD });
    const email = String(payload.email ?? "").toLowerCase();
    if (ALLOWED.length && !ALLOWED.includes(email)) return deny(403, "This account is not allowed.");
    return NextResponse.next();
  } catch {
    return deny(401, "Invalid Cloudflare Access token.");
  }
}

export const config = {
  matcher: ["/((?!_next/static|favicon.ico).*)"],
};
