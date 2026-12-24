"use client";

import { TriangleAlert } from "lucide-react";
import { useEffect } from "react";
import { EmptyState } from "@/components/ui";

/** `retry` asks the server again (a database that was down); `reset` only draws the same answer once more. */
export default function ErrorPage({ error, retry, reset }: { error: Error & { digest?: string }; retry?: () => void; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <EmptyState heading="h1" icon={<TriangleAlert strokeWidth={1.8} />} title="Halaman ini gagal dibuka" action={<button type="button" className="btn btn-primary btn-lg" onClick={() => (retry ?? reset)()}>Coba lagi</button>}>
      Data lo aman. Coba lagi, atau cek apakah database-nya lagi jalan.
    </EmptyState>
  );
}
