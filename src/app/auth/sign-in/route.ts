import type { Provider } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { requestOrigin } from "@/lib/request-origin";
import { createClient } from "@/lib/supabase/server";

const PROVIDERS = new Set<Provider>(["google", "linkedin_oidc"]);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = requestOrigin(request);
  const provider = url.searchParams.get("provider") as Provider | null;
  const next = url.searchParams.get("next")?.startsWith("/") ? url.searchParams.get("next")! : "/";
  if (!provider || !PROVIDERS.has(provider) || (provider === "linkedin_oidc" && process.env.NEXT_PUBLIC_LINKEDIN_LOGIN_ENABLED !== "true")) {
    return NextResponse.redirect(new URL("/login?error=provider", origin));
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(next)}` },
  });
  if (error) return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(error.message)}`, origin));
  return NextResponse.redirect(data.url);
}
