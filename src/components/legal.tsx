import Link from "next/link";
import type { ReactNode } from "react";
import { PageHead } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";

export const LEGAL_CONTACT = "uumaarrrrr22@gmail.com";
export const LEGAL_UPDATED = "10 Oktober 2026";

const BODY = "space-y-5 text-[15px] leading-[23px] text-[#45413f] [&_a]:font-medium [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-3 [&_h2]:mb-1 [&_h2]:text-[16px] [&_h2]:leading-[22px] [&_h2]:font-semibold [&_h2]:text-foreground [&_li]:mt-1.5 [&_strong]:font-semibold [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:pl-5";

/** The email address in the running text. */
export const Contact = () => <a href={`mailto:${LEGAL_CONTACT}`} className="[overflow-wrap:anywhere]">{LEGAL_CONTACT}</a>;

/** Privasi and Ketentuan. Signed out it is a page of its own; signed in it sits in the app's sheet. */
export async function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  const signedIn = (await getCurrentUser()) != null;
  const updated = `Terakhir diperbarui ${LEGAL_UPDATED}`;
  const links = (
    <nav aria-label="Halaman hukum" className="mt-7 flex flex-wrap items-center gap-x-5 border-t border-border pt-3 text-[14px] text-muted-foreground [&>a]:inline-flex [&>a]:min-h-10 [&>a]:items-center [&>a:hover]:text-foreground">
      <Link href="/privacy" aria-current={title === "Privasi" ? "page" : undefined}>Privasi</Link>
      <Link href="/terms" aria-current={title === "Ketentuan" ? "page" : undefined}>Ketentuan</Link>
      {!signedIn && <Link href="/login" className="ml-auto">Masuk</Link>}
    </nav>
  );

  if (signedIn) {
    // The app shell already has <main> and the page background.
    return (
      <div className="max-w-[720px]">
        <div className="lg:hidden"><PageHead back={{ href: "/menu", label: "Lainnya" }} title={title} sub={updated} /></div>
        <div className="hidden lg:block"><PageHead title={title} sub={updated} /></div>
        <article className="card p-5 sm:p-8"><div className={BODY}>{children}</div>{links}</article>
      </div>
    );
  }
  return (
    <main className="px-4 py-8 sm:py-[60px]">
      <article className="card mx-auto max-w-[720px] rounded-[20px] p-6 sm:p-10">
        <h1 className="text-[28px] leading-[34px] font-semibold tracking-[-0.02em]">{title}</h1>
        <p className="mt-0.5 mb-5 text-[14px] leading-5 text-muted-foreground">{updated}</p>
        <div className={BODY}>{children}</div>
        {links}
      </article>
    </main>
  );
}
