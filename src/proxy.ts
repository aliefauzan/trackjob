import { NextResponse, type NextRequest } from "next/server";
import { crossSiteWrite } from "@/lib/cross-site";
import { requestOrigin } from "@/lib/request-origin";
import { updateSession } from "@/lib/supabase/proxy";

const PUBLIC_PATHS = ["/login", "/auth/callback", "/auth/sign-in", "/auth/dev-sign-in", "/privacy", "/terms"];

export async function proxy(request: NextRequest) {
  // Before anything signs in.
  if (crossSiteWrite(request)) return NextResponse.json({ error: "Cross-site request refused" }, { status: 403 });
  const { response, user, offline } = await updateSession(request);
  const pathname = request.nextUrl.pathname;
  const isPublic = PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));

  if (!user && !isPublic) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    login.searchParams.set("next", pathname + request.nextUrl.search);
    if (offline) login.searchParams.set("error", "offline");
    return NextResponse.redirect(login);
  }

  if (user && pathname === "/login") {
    // Carry the session cookies just set (refresh or local auto-login) onto the redirect.
    const redirect = NextResponse.redirect(new URL("/", requestOrigin(request)));
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
