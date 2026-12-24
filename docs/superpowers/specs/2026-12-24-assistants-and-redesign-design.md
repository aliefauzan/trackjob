# TrackJob: asisten bebas pilih dan tampilan baru

Status: menunggu persetujuan. Desain layar: file Figma `dashbord`, Page 1, frame `TrackJob · …` (60 layar).

## Tujuan

1. TrackJob gampang dimengerti: buka, langsung tau apa yang harus dikerjain.
2. Alurnya sama dengan cara melamar yang nyata: CV jadi tab di Google Docs, form diisi asisten di Chrome, user yang klik kirim.
3. Teman yang pakai Codex atau Antigravity bisa pakai TrackJob tanpa Claude.

## Yang tidak dikerjakan

- Asisten tidak pernah submit lamaran, mengetik kata sandi, atau mengirim email.
- Tidak ada akun bersama atau versi cloud. Tiap orang memasang TrackJob di laptopnya sendiri.
- `setup.sh` tetap khusus macOS. Linux dan Windows (WSL) tetap ikut `docs/SETUP-LOCAL.id.md`.
- Tidak mengubah scraper dan aturan saringan.

## Keputusan

| Hal | Keputusan | Alasan |
|---|---|---|
| Asisten | Satu pilihan `assistant`: `claude`, `codex`, `antigravity`. API key tetap ada sebagai jalan lain. | Semua panggilan AI sudah lewat `runLightweight` dan `runWriting`, jadi cukup tambah adapter di bawahnya. |
| Default | `claude` | Pemasangan yang sudah ada tidak berubah. |
| Cek koneksi | Jawaban "belum login" dari CLI dipercaya. Jawaban "sudah login" dibuktikan dengan satu panggilan kecil. | Di laptop ini `codex login status` menjawab "Logged in", padahal token-nya sudah dicabut dan `codex exec` gagal. |
| Skill | Ditulis sekali di `.agents/skills/`. `.claude/skills/<nama>` jadi symlink ke sana. | Codex dan Antigravity membaca `.agents/skills`. Claude Code membaca `.claude/skills`. |
| Mulai melamar | Tombol Lamar menampilkan perintah untuk ditempel ke asisten. Asisten melapor balik lewat `pnpm tj`. | Browser dan Google Docs hanya bisa dipakai dari sesi asisten, bukan dari server TrackJob. |
| Buka form | Server lokal memfokuskan tab Chrome yang sudah terisi lewat AppleScript. Kalau tab-nya sudah hilang, tampilkan "Tab-nya sudah ketutup" dan tawarkan isi ulang. | Link biasa membuka tab baru yang kosong, jadi isian asisten tidak kelihatan. |
| Bahasa | Bahasa Indonesia santai (`lo`), tanpa sistem multi-bahasa. | Sesuai Figma. |
| Repo | Kerja di fork, branch baru. Tidak push dan tidak PR ke upstream tanpa izin. | |

### Pilihan yang tidak diambil

- **Hanya API key untuk Codex dan Antigravity.** Paling gampang, tapi teman harus bayar API di luar langganannya.
- **Server TrackJob yang menjalankan asisten untuk mengisi form.** Lebih otomatis, tapi butuh izin penuh tanpa pengawasan, dan caranya beda di tiap asisten. Bisa dicoba setelah alur salin-perintah stabil.

## Kemampuan tiap asisten

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Panggilan tanpa layar | `claude -p` | `codex exec` | `agy -p` |
| Jawaban sesuai skema | `--json-schema` | `--output-schema <file>` | `--json-schema` |
| Chrome milik user | Ekstensi Claude | Ekstensi Codex | `/browser` di IDE atau CLI. App dengan akun Google pribadi memakai browser bawaan. |
| Akses file saat dipanggil server | Nilai loker: tidak ada. CV dari portfolio: dibatasi ke foldernya dengan `--restricted`. | Dimatikan (`features.shell_tool=false`) | Belum ada cara yang pasti. Harus lolos tes di Tahap 1 Tugas 3. |
| Status uji | Sudah dipakai | Belum: login kedaluwarsa | Belum: `agy` belum dipasang |

Akses Google Docs dari Codex dan Antigravity belum dipastikan. Kalau tidak ada, skill memakai Chrome untuk menulis ke Docs, dan pilihan terakhir adalah PDF.

## Tahapan

Tiap tahap bisa dipakai sendiri. Rencana rinci tahap berikutnya ditulis setelah tahap sebelumnya selesai.

### Tahap 1: asisten bebas pilih

Hasil: nilai loker, bikin CV, surat, dan bahan interview jalan pakai Claude Code atau Codex. Antigravity ikut kalau lolos tes keamanan; kalau tidak, ia dipakai lewat skill dan API key.
Rencana: `docs/superpowers/plans/2026-12-24-assistants.md`.

### Tahap 2: tampilan utama

Frame Figma baris 1 dan 2, kecuali `Detail lamaran, jawaban form` (Tahap 3).

**Tampilan**

- Token warna, font Geist, dan komponen dasar di `globals.css` dan `src/components/ui.tsx`.
- Menu jadi 3 utama (Hari ini, Loker, Lamaran) dan 4 lainnya.
- `/queue` dan `/tracker` digabung jadi `/lamaran` (papan, daftar, selesai). Alamat lama dialihkan lewat `redirects` di `next.config.ts`, termasuk `/tracker?show=…`. Link di `notify.ts`, `onboarding.ts`, `list-memory.tsx`, dan dokumentasi ikut diganti.

**Data yang belum ada**

Hari ini butuh tau siapa yang harus bergerak. Sekarang itu hanya tersirat di `next_action_note`, yaitu catatan bebas sampai 217 karakter. Karena itu `jobs` mendapat dua kolom:

- `waiting_on`: `me`, `them`, atau kosong.
- `todo`: kalimat pendek untuk kartu, maksimal 60 karakter, misalnya "Ikut interview AI".

Kalau `waiting_on` kosong, berlaku `me` untuk:

1. tahap `ready`;
2. `interview_at` yang akan datang;
3. tahap `screening` sampai `offer` dengan `next_action_at` yang sudah lewat;
4. tahap `applied` dengan `next_action_at` yang sudah lewat dan ada kontaknya. Tanpa kontak, follow-up tidak bisa dikerjakan.

Selain itu `them`. Keduanya bisa diisi dari halaman Ubah info dan `pnpm tj set`. Catatan lama diisi sekali: asisten membaca catatannya, membuat daftar usulan, dan user menyetujui sebelum disimpan.

**Angka**

Satu fungsi `applicationTotals()` di `repo.ts`, dipakai halaman Hari ini, Analitik, dan `tj stats`:

- Terkirim: `applied_at` terisi, atau tahapnya `applied` sampai `accepted`, atau `rejected`.
- Dibalas: terkirim, dan tahapnya bukan `applied`.
- Lanjut: tahap `screening` sampai `accepted`.

Per 24 Desember hasilnya 128, 34, dan 8. Sekarang halaman Today menampilkan 78 terkirim dan `tj stats` 32, karena sebagian lamaran tidak punya tanggal kirim atau riwayat tahap.

**Fitur lama yang tidak boleh hilang**

- Unduh PDF CV dan surat, bantuan isi Easy Apply beserta batas hariannya, dan tombol "Nggak jadi". Semuanya pindah dari `/queue` ke detail lamaran dan daftar Siap dikirim.
- Tombol di Loker berlabel "Siapkan CV" dan tetap menjalankan pembuat CV yang sekarang. Labelnya jadi "Lamar" di Tahap 3.

**Bahasa isi AI**

Ringkasan dan peringatan dari penilaian loker sekarang berbahasa Inggris. Prompt `scoreJob` diubah supaya `summary` dan `redFlags` berbahasa Indonesia. Nama skill tetap apa adanya. Hasil lama tetap Inggris sampai lokernya dinilai ulang.

Selesai kalau: ketiga tempat menampilkan angka yang sama, tiap tugas di Hari ini punya satu tombol yang jalan, dan semua alamat lama masih sampai ke halaman yang benar.

### Tahap 3: alur lamar

Frame Figma baris 3 bagian lamar, `Detail lamaran, jawaban form`, dan `Profil, CV di Google Docs`.

**Laporan dari asisten**

- Tabel `apply_runs`: loker, asisten, langkah (`read`, `cv`, `form`, `audit`, `send`), status (`working`, `needs_you`, `ready`, `sent`, `stopped`, `failed`), yang dibutuhkan dari user, alamat form, jawaban yang diisi, isian yang dikosongkan, dan waktu laporan terakhir.
- Satu loker hanya punya satu proses aktif. Proses `working` tanpa laporan selama 30 menit ditampilkan sebagai terputus, supaya sesi asisten yang ditutup tidak terlihat jalan terus.
- `pnpm tj apply <id> …` dipakai semua asisten untuk lapor. `sent` memakai jalur yang sama dengan `tj stage <id> applied`, jadi CV, gaji, dan follow-up tetap tercatat.

**Skill `job-apply`**

- Isinya umum, karena repo ini publik. Alamat Google Docs tetap di `.env.local` (`CV_DOC_URL`). Tab induk per jenis kerja disimpan di setelan. Jawaban form diambil dari Bank jawaban. Aturan pribadi user tetap di `CLAUDE.md` miliknya, di luar repo.
- Berhenti sebelum kirim, sebelum mengetik kata sandi, dan saat form melarang jawaban AI.

**CV di Google Docs atau PDF**

- Setelan baru "CV disimpan di": Google Docs atau PDF. Teman yang asistennya tidak bisa membuka Google Docs tetap memakai pembuat CV bawaan.
- Jumlah tab dilaporkan asisten, karena TrackJob tidak punya akses ke Google Docs. Peringatan muncul mulai 95 tab. Tab hanya dihapus setelah user memilihnya.

**Buka tab Chrome**

- AppleScript, khusus macOS. Pertama kali dipakai, macOS meminta izin mengontrol Chrome.
- Alamat dikirim sebagai argumen, bukan disambung ke teks skrip. Tab dicocokkan dari domain dan path, karena parameter alamat form sering berubah.
- Di Linux, WSL, atau browser bawaan Antigravity, tombolnya diganti petunjuk tempat tab itu berada.

**Kabar dari Gmail**

- Opsional, hanya untuk asisten yang punya akses email. Asisten membaca email lalu melapor lewat `pnpm tj mail`. TrackJob tidak menyimpan isi email, hanya perusahaan, ringkasan satu baris, tanggal, dan link.
- Draft balasan dibuat asisten di Gmail. User yang klik Send.

Selesai kalau: satu loker nyata jalan dari tombol Lamar sampai "siap lo kirim" dengan Claude Code, lalu diulang dengan Codex.

### Tahap 4: halaman sisanya

Frame Figma baris 3 bagian pencarian, dan baris 4 sampai 7: Pencarian, Persiapan interview, Analitik, Data diri, Jawaban form, 7 halaman Pengaturan, layar kosong dan gagal, dan versi HP.

- Grafik pencarian yang selesai dibuat 21 Desember tidak dihapus. Halaman Pencarian memakai daftar sederhana dari Figma, dengan link "Lihat grafik" ke tampilan lama.
- Kerangka HP (menu bawah) ikut Tahap 2, supaya TrackJob tetap bisa dibuka dari HP selama peralihan. Tahap 4 merapikan tiap halamannya.

Selesai kalau: tiap frame Figma punya halaman yang jalan, dan tidak ada halaman gaya lama yang tersisa selain grafik pencarian.

## Alamat halaman

| Frame Figma | Alamat | Tahap |
|---|---|---|
| Hari ini, Baru mulai | `/` | 2 |
| Loker, belum dicek, dilewati | `/jobs` | 2 |
| Tambah loker | `/jobs/new` | 2 |
| Detail loker, detail lamaran | `/jobs/[id]` | 2 |
| Lamaran: papan, daftar, selesai | `/lamaran` | 2 |
| Lamar pakai asisten, lagi disiapin, butuh lo, siap lo kirim, tandai terkirim | `/lamaran/kirim` | 3 |
| Kabar dari Gmail | `/lamaran/kabar` | 3 |
| Profil, CV di Google Docs | `/profile` | 3 |
| Data diri, Jawaban form | `/profile/data`, `/answers` | 4 |
| Pencarian: jalan, selesai, riwayat, atur | `/hunt` | 4 |
| Persiapan interview | `/prep` | 4 |
| Analitik | `/analitik` | 4 |
| Pengaturan, Aktivitas | `/settings`, `/activity` | 4 |
| Masuk, Privasi | `/login`, `/privacy`, `/terms` | 4 |

`/jobs/[id]` tidak berubah, karena link-nya sudah tersebar di pesan dan catatan.

## Layar yang belum ada di Figma

- Pilihan "CV disimpan di" di Pengaturan.
- Link "Lihat grafik" di halaman Pencarian.
- Keadaan "Tab-nya sudah ketutup" dan "Asisten terputus" di alur lamar.
