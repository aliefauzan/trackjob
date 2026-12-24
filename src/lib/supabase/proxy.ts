import { createServerClient } from "@supabase/ssr";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { localAutoLoginCredentials } from "@/lib/local-auto-login";

export async function updateSession(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) return { response: NextResponse.next({ request }), user: null, offline: false };

  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  const current = await supabase.auth.getUser();
  let { user } = current.data;
  // Docker is off, or no internet: that is not the same as being signed out.
  let offline = isAuthRetryableFetchError(current.error);

  // Running on your own machine: sign in as the dev user so there is no login page.
  if (!user) {
    const creds = localAutoLoginCredentials(process.env, {
      host: request.headers.get("host"),
      forwardedHost: request.headers.get("x-forwarded-host"),
    });
    if (creds) {
      const { data, error } = await supabase.auth.signInWithPassword(creds);
      offline = isAuthRetryableFetchError(error);
      if (error) console.warn(`[auth] local auto-login failed: ${error.message}`);
      else user = data.user;
    }
  }
  return { response, user, offline };
}
