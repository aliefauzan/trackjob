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

Catatan: kedua bentuk di atas baru jalan setelah branch installer di-merge ke `main`.
Sebelum itu, clone dengan `-b <branch>`, lalu jalankan `./setup.sh` di dalam clone.
Untuk bentuk `curl`, ganti `main` di URL dengan nama branch dan set `TRACKJOB_BRANCH=<branch>` di depan `bash`.

Script aman dijalankan ulang. Tiap langkah mengecek dulu, dan `.env.local` yang sudah ada tidak ditimpa.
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

## Langkah berikutnya di app

1. Halaman **Hari ini**: ikuti langkah-langkahnya sampai habis.
2. **Pengaturan → Situs loker → "Nyalain semua yang gratis"**: menyalakan semua sumber gratis dan menambah 24 career board perusahaan.
3. **Profil dan CV → Jawaban form**: jawab pertanyaan form yang umum satu kali.
4. Opsional, **Pengaturan → Situs loker → "Akun buat situs yang minta login"**: login Threads atau LinkedIn untuk scraper. Bisa juga lewat `pnpm signin threads` atau `pnpm signin linkedin`.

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
| Output berisi `LOGIN_NEEDED threads` atau `LOGIN_NEEDED linkedin` | `pnpm signin <site>`, login sendiri di jendela yang terbuka |
| Glints dan JobStreet dilewati | Pasang Google Chrome: `brew install --cask google-chrome` |

Referensi perintah lengkap: [CLI.md](CLI.md).
