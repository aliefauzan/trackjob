# TrackJob: mulai cepat (macOS)

Satu perintah memasang semuanya dan membuka app di `http://127.0.0.1:3000`.
Jalur manual langkah demi langkah ada di [SETUP-LOCAL.id.md](SETUP-LOCAL.id.md).

## Yang kamu butuhkan

- Mac (script ini hanya untuk macOS).
- Langganan untuk satu asisten AI: Claude Pro atau Max (Claude Code), atau paket ChatGPT yang punya Codex. Asisten memberi skor lowongan dan membaca CV kamu. Bedanya ada di [Pilih asisten](README.id.md#pilih-asisten).
- CV kamu: file PDF, Word `.docx`, `.txt`, atau link Google Docs publik.
- Ruang disk kosong sekitar 10 GB.
- Waktu 15 sampai 30 menit untuk pertama kali. Bagian terlama adalah download image database.

## Satu perintah

```bash
git clone https://github.com/aliefauzan/trackjob.git ~/trackjob
cd ~/trackjob
./setup.sh ~/Downloads/cv.pdf
```

CV di Google Docs? Bagikan dulu sebagai "Siapa saja yang memiliki link" (Viewer), lalu pakai link-nya.
Kalau Doc punya beberapa tab, buka tab CV-nya dan salin alamat dari browser (harus ada `?tab=…`).

```bash
./setup.sh "https://docs.google.com/document/d/ID_DOC/edit?tab=t.ID_TAB"
```

Tanpa clone:

```bash
curl -fsSL https://raw.githubusercontent.com/aliefauzan/trackjob/main/setup.sh | bash -s -- ~/Downloads/cv.pdf
```

Script aman dijalankan ulang, juga setelah `git pull`: database lama ikut diperbarui dan datanya tetap ada. Tiap langkah mengecek dulu, dan `.env.local` yang sudah ada tidak ditimpa.
Variabel opsional: `TRACKJOB_DIR`, `TRACKJOB_LOCAL_DIR`, `TRACKJOB_REPO`, `TRACKJOB_BRANCH`, `TRACKJOB_NO_LAUNCH=1` (pasang saja, app tidak dijalankan), `TRACKJOB_ASSISTANT=claude|codex|antigravity` (lewati pertanyaan asisten).

## Yang akan ditanyakan

1. Password Mac. Hanya kalau Homebrew harus memasang sesuatu.
2. Asisten yang kamu pakai. Tekan Enter untuk Claude Code.
3. Login asisten itu. Browser terbuka, kamu login sendiri di sana.
4. Lokasi file CV. Hanya kalau kamu tidak menulisnya di perintah. Tekan Enter untuk upload nanti di app.

TrackJob tidak pernah mengetik password dan tidak pernah submit lamaran. Kamu yang klik Submit.

## Pemakaian harian

```bash
cd ~/trackjob
pnpm launch   # nyalakan Docker, database, web dan worker, lalu buka app
pnpm hunt     # cari di semua sumber, lalu beri skor hasilnya
pnpm check    # cek apa yang kurang dan cara memperbaikinya
```

Hentikan `pnpm launch` dengan Ctrl+C. Database tetap jalan di background.

## Update ke versi baru

Matikan TrackJob dulu (Ctrl+C), lalu:

```bash
cd ~/trackjob && git pull && ./setup.sh
```

Tekan Enter kalau ditanya asisten atau CV. Data kamu tetap ada. Kalau `git pull` gagal, lihat [README](../README.md#update-kalau-sudah-punya-trackjob).

## Langkah berikutnya di app

1. Halaman **Hari ini**: ikuti langkah "Mulai dari sini". Setelah CV, posisi, dan situs beres, tombol **Cari loker baru** muncul.
2. **Pengaturan → Situs loker → "Nyalain semua yang gratis"**: menyalakan semua sumber gratis dan 24 career board perusahaan.
3. **Profil dan CV → Jawaban form**: jawab pertanyaan form yang umum satu kali.
4. CV kamu di Google Docs? **Pengaturan → Asisten AI → CV disimpan di → Google Docs**, lalu tempel link-nya. Panduannya: [CV-GOOGLE-DOCS.id.md](CV-GOOGLE-DOCS.id.md).
5. Opsional, **Pengaturan → Situs loker → "Akun buat situs yang minta login"**: login Threads atau LinkedIn untuk pencarian. Bisa juga lewat `pnpm signin threads` atau `pnpm signin linkedin`.

## Melamar

1. Buka satu loker, klik **Lamar**, pilih asisten, lalu salin perintahnya.
2. Buka asisten itu di folder TrackJob dan tempel perintahnya. Asisten menyiapkan CV dan mengisi form di Chrome kamu.
3. Prosesnya kelihatan di **Lamaran → Kirim**. Kalau asisten butuh kamu (login, kode, esai), TrackJob bilang di sana dan di Hari ini.
4. Kamu cek form-nya dan klik kirim sendiri. Setelah itu klik **Sudah gw kirim**.

Melamar tanpa asisten juga bisa: klik **Sudah gw kirim** di halaman lokernya supaya tercatat.

Risiko: pencarian dengan login LinkedIn bisa membuat akun LinkedIn kamu dibatasi. Login itu hanya dipakai saat pencarian tanpa login kena limit. Matikan dengan `pnpm tj sources session-linkedin=off`.

## Kalau ada masalah

Jalankan `pnpm check` dulu. Tiap baris yang gagal menampilkan cara memperbaikinya.

| Gejala | Solusi |
|---|---|
| Setup berhenti di "container runtime did not start" | Buka Docker Desktop atau jalankan `colima start`, lalu ulangi `./setup.sh` |
| App tidak terbuka atau database mati | `pnpm launch`, lalu `pnpm check` |
| Lowongan ketemu tapi tidak ada skor | `pnpm check`. Kalau asistennya logout: `claude auth login` atau `codex login`, lalu `pnpm hunt` lagi |
| Halaman login muncul dengan tulisan "Database-nya belum jalan" | Buka Docker, tunggu sebentar, lalu klik "Coba lagi". Kalau tetap mati: `pnpm launch` |
| CV PDF gagal dibaca | PDF hasil scan tidak punya teks. Tempel isi CV sebagai teks di **Profil dan CV** |
| Asisten bilang sudah login, tapi TrackJob bilang belum | Login-nya sudah dicabut. Logout dulu, lalu login lagi: `codex logout` dan `codex login`, atau `claude auth logout` dan `claude auth login` |
| Output berisi `LOGIN_NEEDED threads` atau `LOGIN_NEEDED linkedin` | `pnpm signin <site>`, login sendiri di jendela yang terbuka |
| Claude Code logout terus | Versi sebelum 2.1.329 punya bug ini di macOS. Jalankan `claude update` (Homebrew: `brew upgrade --cask claude-code`), lalu `claude auth login` |
| Port 3000 dipakai aplikasi lain | Tidak perlu apa-apa. `pnpm launch` memakai port berikutnya dan membuka alamat yang benar |
| Google Docs "Access denied" di Chrome | Chrome login ke akun Google lain. Ganti ke akun pemilik dokumennya |
| Glints dan JobStreet dilewati | Pasang Google Chrome: `brew install --cask google-chrome` |

Referensi perintah lengkap: [CLI.md](CLI.md).
