import { BriefcaseBusiness, Globe2, ShieldCheck } from "lucide-react";
import { safeNext } from "@/lib/safe-next";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  const error = typeof params.error === "string" ? params.error : null;
  const linkedinEnabled = process.env.NEXT_PUBLIC_LINKEDIN_LOGIN_ENABLED === "true";
  const devEmailLogin = process.env.TRACKJOB_DEV_EMAIL_LOGIN === "true";

  return (
    <main className="grid min-h-screen bg-[#f5f7f4] lg:grid-cols-[1.1fr_0.9fr]">
      <section className="hidden border-r border-black/[0.06] bg-[#17372f] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="flex items-center gap-3 text-sm font-semibold tracking-wide">
          <span className="flex size-10 items-center justify-center rounded-xl bg-white text-[#17372f]">TJ</span>
          TrackJob
        </div>
        <div className="max-w-xl">
          <p className="text-sm font-medium text-emerald-200">Your global job search workspace</p>
          <h1 className="mt-4 text-5xl font-semibold tracking-[-0.045em] text-balance">Find better roles. Keep every application moving.</h1>
          <div className="mt-10 grid gap-4 text-sm text-emerald-50/80 sm:grid-cols-3">
            <div><Globe2 className="mb-3 size-5 text-emerald-300" />Global job sources</div>
            <div><BriefcaseBusiness className="mb-3 size-5 text-emerald-300" />One application tracker</div>
            <div><ShieldCheck className="mb-3 size-5 text-emerald-300" />Private workspace</div>
          </div>
        </div>
        <p className="text-xs text-emerald-50/45">Powered by Supabase</p>
      </section>

      <section className="flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md rounded-3xl border border-black/[0.07] bg-white p-7 shadow-[0_24px_80px_rgba(23,55,47,0.10)] sm:p-9">
          <div className="mb-8 lg:hidden"><span className="brand-mark">TJ<span aria-hidden className="brand-dot" /></span></div>
          <p className="text-xs font-semibold tracking-[0.14em] text-emerald-700 uppercase">Welcome</p>
          <h2 className="mt-2 text-3xl font-semibold tracking-[-0.035em] text-zinc-950">Sign in to TrackJob</h2>
          <p className="mt-2 text-sm leading-6 text-zinc-500">Use your Google account. Your jobs, settings, and application history stay linked to your account.</p>

          {error && <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">Login failed. Try again or check Supabase OAuth settings.</div>}

          <div className="mt-7 space-y-3">
            <a href={`/auth/sign-in?provider=google&next=${encodeURIComponent(next)}`} className="btn flex h-12 w-full justify-center text-sm font-semibold">
              <span className="text-lg font-bold text-blue-600">G</span> Continue with Google
            </a>
            {linkedinEnabled && (
              <a href={`/auth/sign-in?provider=linkedin_oidc&next=${encodeURIComponent(next)}`} className="btn flex h-12 w-full justify-center bg-[#0A66C2] text-sm font-semibold text-white hover:bg-[#0959a8]">
                <span className="font-bold">in</span> Continue with LinkedIn
              </a>
            )}
          </div>

          {devEmailLogin && (
            <form action="/auth/dev-sign-in" method="post" className="mt-6 space-y-3 border-t border-black/[0.07] pt-6">
              <p className="text-xs font-semibold tracking-[0.14em] text-zinc-500 uppercase">Local dev login</p>
              <input type="hidden" name="next" value={next} />
              <input name="email" type="email" autoComplete="username" required placeholder="Email" className="h-11 w-full rounded-xl border border-black/10 px-3 text-sm" />
              <input name="password" type="password" autoComplete="current-password" required placeholder="Password" className="h-11 w-full rounded-xl border border-black/10 px-3 text-sm" />
              <button type="submit" className="btn flex h-11 w-full justify-center text-sm font-semibold">Sign in with email</button>
            </form>
          )}

          <p className="mt-6 text-center text-xs leading-5 text-zinc-500">By continuing, you agree to the <a href="/terms" className="underline hover:text-zinc-600">Terms of Service</a> and <a href="/privacy" className="underline hover:text-zinc-600">Privacy Policy</a>.</p>
        </div>
      </section>
    </main>
  );
}
