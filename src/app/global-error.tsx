"use client";

import { TriangleAlert } from "lucide-react";
import { Geist } from "next/font/google";
import { useEffect } from "react";
import { EmptyState } from "@/components/ui";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin"] });

/**
 * The root layout reads the database for the menu counts, and error.tsx does not cover the layout.
 * So this is the page people get when the database is down. It replaces the layout: own html, body and styles.
 */
export default function GlobalError({ error, retry, reset }: { error: Error & { digest?: string }; retry?: () => void; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <html lang="id" className={`${geist.variable} h-full antialiased`}>
      <body className="app-plain font-sans">
        <title>TrackJob gagal dibuka</title>
        <main className="mx-auto max-w-xl px-4 py-16">
          <EmptyState heading="h1" icon={<TriangleAlert strokeWidth={1.8} />} title="TrackJob gagal dibuka" action={<button type="button" className="btn btn-primary btn-lg" onClick={() => (retry ?? reset)()}>Coba lagi</button>}>
            Data lo aman. Biasanya database-nya belum jalan. Buka Docker, tunggu sebentar, lalu coba lagi.
          </EmptyState>
        </main>
      </body>
    </html>
  );
}
