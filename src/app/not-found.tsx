import { Search } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/ui";

export const metadata = { title: "Halaman nggak ada" };

export default function NotFound() {
  return (
    <EmptyState heading="h1" icon={<Search strokeWidth={1.8} />} title="Halaman ini nggak ada" action={<Link href="/" className="btn btn-primary btn-lg">Balik ke Hari ini</Link>}>
      Mungkin lokernya sudah lo hapus, atau <span className="whitespace-nowrap">link-nya</span> salah.
    </EmptyState>
  );
}
