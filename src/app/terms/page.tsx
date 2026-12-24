import Link from "next/link";
import { Contact, LegalPage } from "@/components/legal";

export const metadata = { title: "Ketentuan" };

export default function TermsPage() {
  return (
    <LegalPage title="Ketentuan">
      <p>Dengan masuk ke TrackJob, lo setuju sama ketentuan ini.</p>

      <section>
        <h2>Layanannya</h2>
        <p>TrackJob ngebantu lo nemuin loker, nyiapin bahan lamaran, dan mantau lamaran lo. Layanan ini disediakan apa adanya, tanpa jaminan soal ketersediaan, ketepatan isi loker, atau hasil rekrutmen.</p>
      </section>

      <section>
        <h2>Tanggung jawab lo</h2>
        <ul>
          <li>Pastiin informasi yang lo kirim ke perusahaan akurat, dan cek isi buatan AI sebelum dipakai.</li>
          <li>Pakai fitur otomatis dengan bertanggung jawab, dan sesuai ketentuan situs loker yang lo sambungkan.</li>
          <li>Jangan menyalahgunakan layanan, mencoba membuka data pengguna lain, atau mengganggu jalannya layanan.</li>
        </ul>
      </section>

      <section>
        <h2>Isi punya lo</h2>
        <p>Isi yang lo tambahin tetap milik lo. Lo mengizinkan TrackJob memprosesnya cuma buat menjalankan layanan, seperti yang dijelasin di <Link href="/privacy">Privasi</Link>.</p>
      </section>

      <section>
        <h2>Berhenti pakai</h2>
        <p>Lo bisa berhenti pakai TrackJob dan minta data lo dihapus kapan aja. Akses bisa ditangguhkan buat akun yang menyalahgunakan layanan.</p>
      </section>

      <section>
        <h2>Perubahan dan kontak</h2>
        <p>Ketentuan ini bisa diperbarui; tanggal di atas menunjukkan versi terbarunya. Kontak: <Contact />.</p>
      </section>
    </LegalPage>
  );
}
