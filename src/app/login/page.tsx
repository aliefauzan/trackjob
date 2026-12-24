import { Lock } from "lucide-react";
import Link from "next/link";
import { safeNext } from "@/lib/safe-next";

export const metadata = { title: "Masuk" };

/** Codes our own sign-in routes send, and the one Supabase answer worth its own line. Anything else gets the general one. */
function errorText(error: string): string {
  if (error === "missing_credentials") return "Isi email sama kata sandinya dulu.";
  if (error === "offline" || /fetch failed/i.test(error)) return "Database-nya belum jalan. Buka Docker, tunggu sebentar, lalu coba lagi. Kalau Supabase lo online, cek internet lo.";
  if (/invalid login credentials/i.test(error)) return "Email atau kata sandinya salah.";
  if (error === "provider") return "Cara masuk ini belum diaktifin.";
  return "Gagal masuk. Coba lagi, atau cek setelan login Supabase.";
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  const error = typeof params.error === "string" ? params.error : null;
  const linkedinEnabled = process.env.NEXT_PUBLIC_LINKEDIN_LOGIN_ENABLED === "true";
  const devEmailLogin = process.env.TRACKJOB_DEV_EMAIL_LOGIN === "true";
  const provider = (id: string) => `/auth/sign-in?provider=${id}&next=${encodeURIComponent(next)}`;

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="card w-full max-w-[420px] rounded-[20px] p-6 sm:px-[34px] sm:py-9">
        <h1 className="text-[24px] leading-[30px] font-semibold tracking-[-0.02em]">Masuk ke TrackJob</h1>
        <p className="mt-1 text-[15px] leading-[21px] text-muted-foreground">Lanjutin cari kerja lo</p>

        {error && <p role="alert" className="mt-5 rounded-[14px] bg-tone-red px-4 py-3 text-[14px] leading-5 text-destructive">{errorText(error)}</p>}
        {error === "offline" && <a href={next} className="btn btn-primary mt-3 h-[42px] w-full text-[14px]">Coba lagi</a>}

        {devEmailLogin && (
          <form action="/auth/dev-sign-in" method="post" className="mt-5">
            <input type="hidden" name="next" value={next} />
            <label className="block"><span className="label">Email</span>
              <input name="email" type="email" autoComplete="username" required placeholder="nama@email.com" className="input" />
            </label>
            <label className="mt-5 block"><span className="label">Kata sandi</span>
              <span className="relative block">
                <Lock aria-hidden className="pointer-events-none absolute top-3 left-3.5 size-4 text-muted-foreground" strokeWidth={1.8} />
                <input name="password" type="password" autoComplete="current-password" required placeholder="Kata sandi" className="input pl-10" />
              </span>
            </label>
            <button type="submit" className="btn btn-primary mt-5 h-[42px] w-full text-[14px]">Masuk</button>
          </form>
        )}

        <div className={devEmailLogin ? "mt-5 space-y-2.5 border-t border-border pt-5" : "mt-6 space-y-2.5"}>
          {/* These start an OAuth redirect on the server, so they are plain links on purpose. */}
          <a href={provider("google")} className={`btn h-[42px] w-full text-[14px] ${devEmailLogin ? "" : "btn-primary"}`}>Masuk pakai Google</a>
          {linkedinEnabled && <a href={provider("linkedin_oidc")} className="btn h-[42px] w-full text-[14px]">Masuk pakai LinkedIn</a>}
        </div>

        <p className="mt-5 text-center text-[13px] leading-[18px] text-muted-foreground">
          Dengan masuk, lo setuju sama <Link href="/terms" className="underline underline-offset-3 hover:text-foreground">Ketentuan</Link> dan <Link href="/privacy" className="underline underline-offset-3 hover:text-foreground">Privasi</Link>.
        </p>
      </div>
    </main>
  );
}
