import { LegalPage } from "@/components/legal";

export const metadata = { title: "Privasi" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privasi">
      <p>TrackJob itu tempat kerja pribadi buat cari kerja. Kebijakan ini ngejelasin data apa yang TrackJob kumpulin waktu lo masuk, dan dipakai buat apa.</p>

      <section>
        <h2>Data yang dikumpulin</h2>
        <ul>
          <li><strong>Data dasar akun Google</strong>: nama, alamat email, dan foto profil lo, diterima waktu lo masuk pakai Google. TrackJob nggak minta akses ke Gmail, Drive, Kalender, atau kontak lo.</li>
          <li><strong>Isi yang lo tambahin</strong>: CV, detail profil, jawaban tersimpan, preferensi kerja, setelan, dan catatan lamaran.</li>
          <li><strong>Data loker</strong>: loker yang dikumpulin buat lo, skor kecocokan, dokumen yang dibuat, dan riwayat lamaran.</li>
          <li><strong>Kredensial yang lo pilih buat disimpan</strong>: API key penyedia AI yang lo isi di Pengaturan dienkripsi sebelum disimpan.</li>
        </ul>
      </section>

      <section>
        <h2>Dipakai buat apa</h2>
        <ul>
          <li>Buat masukin lo ke akun, dan ngejaga tempat kerja lo cuma bisa dibuka dari akun lo.</li>
          <li>Buat nyari, menilai, dan merapikan loker, dan buat nyusun CV yang disesuaikan, surat lamaran, dan jawaban.</li>
          <li>Teks yang relevan (misalnya CV lo dan deskripsi loker) dikirim ke penyedia AI yang diatur buat tempat kerja lo, supaya hasil itu bisa dibuat.</li>
        </ul>
        <p className="mt-2">TrackJob nggak menjual data lo atau memakainya buat iklan.</p>
      </section>

      <section>
        <h2>Penyimpanan dan akses</h2>
        <p>Data akun dan tempat kerja disimpan di Supabase (PostgreSQL) dengan aturan akses per baris, jadi tiap akun cuma bisa baca datanya sendiri. File yang dibuat disimpan di komputer yang menjalankan TrackJob, di folder yang terikat ke akun lo.</p>
      </section>

      <section>
        <h2>Pilihan lo</h2>
        <p>Lo bisa ubah atau hapus isi di aplikasi kapan aja. TrackJob dipasang sendiri, jadi semua datanya ada di komputer tempat dia dipasang. Buat hapus semuanya, hapus database Supabase-nya dan folder <code>data</code> di folder TrackJob. Kalau yang masang orang lain, minta ke orang itu.</p>
      </section>

      <section>
        <h2>Data pengguna Google</h2>
        <p>Pemakaian informasi yang TrackJob terima dari API Google mengikuti Google API Services User Data Policy, termasuk syarat Limited Use.</p>
      </section>
    </LegalPage>
  );
}
