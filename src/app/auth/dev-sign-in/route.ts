import { NextResponse } from "next/server";
import { requestOrigin } from "@/lib/request-origin";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/safe-next";

// Email + password sign-in for a local Supabase stack, where Google OAuth is not configured.
// Disabled unless TRACKJOB_DEV_EMAIL_LOGIN=true, so production keeps Google-only login.
function devEmailLoginEnabled() {
  return process.env.TRACKJOB_DEV_EMAIL_LOGIN === "true";
}

export async function POST(request: Request) {
  const origin = requestOrigin(request);
  if (!devEmailLoginEnabled()) return NextResponse.redirect(new URL("/login?error=provider", origin), 303);

  const form = await request.formData();
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  const next = safeNext(form.get("next"));
  if (!email || !password) return NextResponse.redirect(new URL("/login?error=missing_credentials", origin), 303);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return NextResponse.redirect(new URL(`/login?error=${encodeURIComponent(error.message)}`, origin), 303);
  return NextResponse.redirect(new URL(next, origin), 303);
}
