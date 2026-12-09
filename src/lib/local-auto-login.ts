/**
 * Local auto-login: when you run TrackJob on your own machine against a local Supabase,
 * skip the login page and sign in as the dev user from .env.local.
 *
 * Only on when all of these hold, so a deployed or tunnelled app still asks for login:
 * - `next dev` (NODE_ENV=development), which `pnpm dev` binds to 127.0.0.1 only. The Host
 *   header alone is client-supplied, so never enable this where the server is reachable
 *   from other machines;
 * - TRACKJOB_LOCAL_AUTO_LOGIN=true and dev email + password are set;
 * - the Supabase URL is on this machine (localhost / 127.0.0.1);
 * - the request host, and any forwarded host, is loopback.
 */

const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|::1)(:\d+)?$/i;

type Env = Record<string, string | undefined>;

function isLoopbackUrl(url: string | undefined) {
  if (!url) return false;
  try {
    return LOOPBACK_HOST.test(new URL(url).host);
  } catch {
    return false;
  }
}

export function localAutoLoginCredentials(
  env: Env,
  headers: { host: string | null; forwardedHost: string | null },
): { email: string; password: string } | null {
  if (env.NODE_ENV !== "development") return null;
  if (env.TRACKJOB_LOCAL_AUTO_LOGIN !== "true") return null;
  const email = env.TRACKJOB_DEV_LOGIN_EMAIL?.trim();
  const password = env.TRACKJOB_DEV_LOGIN_PASSWORD;
  if (!email || !password) return null;
  if (!isLoopbackUrl(env.NEXT_PUBLIC_SUPABASE_URL?.trim())) return null;

  const hosts = [headers.host, ...(headers.forwardedHost?.split(",") ?? [])]
    .map((h) => h?.trim())
    .filter(Boolean) as string[];
  if (!hosts.length || !hosts.every((h) => LOOPBACK_HOST.test(h))) return null;
  return { email, password };
}
