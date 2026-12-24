# TrackJob — Panduan pemakaian (Bahasa Indonesia)

> English overview, architecture and contributor notes: [../README.md](../README.md). Dokumen ini adalah panduan setup dan pemakaian lengkap.

Workspace pencarian kerja global: kumpulkan lowongan LinkedIn dan remote boards → nilai kecocokan dengan CV → buat CV + cover letter khusus → bantu isi form lamaran → lacak proses → siapkan interview.

Data aplikasi disimpan di **Supabase Postgres** dan dipisahkan per akun. Login utama memakai Google. Login LinkedIn tersedia sebagai opsi. Worker, CLI asisten AI, PDF renderer, dan apply assistant tetap berjalan di mesin Node yang menjalankan TrackJob.

## Alur

```
Cari loker ─► Saringan (aturanmu, tanpa AI) ─► Nilai vs CV (asisten / API) ─► Loker cocok
      ─► Lamar: asisten bikin CV (tab Google Docs atau PDF) dan isi form di Chrome ─► kamu cek dan klik kirim
      ─► Lamaran (nunggu balasan → tes → interview → offer) ─► bahan interview disiapkan otomatis
```

> Di Mac, cara tercepat untuk pasang dan update ada di [README utama](../README.md#pasang-dari-awal-mac): cukup `./setup.sh`. Bagian di bawah ini untuk Supabase cloud.

## Setup Supabase (sekali)

Butuh: Node 22+, pnpm, project Supabase, dan PostgreSQL password. Untuk AI-nya, pasang dan login satu asisten (lihat [Pilih asisten](#pilih-asisten)) atau siapkan API key.

1. Buat project Supabase.
2. Buat tabelnya: `supabase link`, lalu `supabase db push`. Jalankan `supabase db push` lagi tiap habis `git pull`.
3. Buka **Authentication → Providers → Google**. Aktifkan provider dan isi OAuth Client ID/Secret.
4. Tambahkan URL app ke **Authentication → URL Configuration → Redirect URLs**:
   - `http://localhost:3000/auth/callback`
   - `https://domain-kamu.com/auth/callback`
5. Salin `.env.example` ke `.env.local`, lalu isi URL, publishable key, transaction-pooler database URL, dan `TRACKJOB_SECRET_KEY`.

```bash
pnpm install
cp .env.example .env.local
pnpm exec playwright install chromium
pnpm dev
```

Buka `http://localhost:3000`, lalu login dengan Google.

### Login LinkedIn opsional

Google tetap login utama. Aktifkan LinkedIn hanya jika dibutuhkan:

1. Buat LinkedIn app dan aktifkan produk **Sign In with LinkedIn using OpenID Connect**.
2. Aktifkan **LinkedIn (OIDC)** di Supabase Authentication Providers.
3. Isi Client ID/Secret dari LinkedIn.
4. Set `NEXT_PUBLIC_LINKEDIN_LOGIN_ENABLED=true`.

Provider aplikasi memakai ID `linkedin_oidc`. Ini berbeda dari flow browser Playwright untuk **Easy Apply**. Apply assistant akan meminta login di browser saat pertama dipakai. Opsi setup awal: `TRACKJOB_OWNER_ID=UUID_AKUN pnpm linkedin:login`.

### Migrasi data SQLite lama

File lama tidak dihapus. Login dengan Google sekali, salin UUID akun dari **Authentication → Users**, lalu:

```bash
TRACKJOB_MIGRATION_OWNER_ID=UUID_AKUN pnpm db:migrate-local
```

Migrasi hanya berjalan jika akun target belum punya data. `data/trackjob.db` tetap menjadi backup lokal.

Lalu di app:

1. **Profil dan CV** → upload PDF, tempel link Google Docs, atau tempel teks CV. Jadikan ini versi *terpanjang*: semua proyek, bullet, dan skill. CV per loker hanya memangkas dan menyusun ulang, tidak menambah.
2. **Profil dan CV → Data diri** → isi nomor HP, kota, gaji yang diharapkan, dan lainnya (dipakai untuk isi form).
3. **Pengaturan** → situs loker, kata kunci, saringan, jadwal. **Asisten AI** bisa mengalihkan kerjaan AI ke API key dan model pilihanmu. **Asisten AI → Lanjutan → Folder portfolio** = repo yang berisi skill `job-apply-cv`.
4. **Profil dan CV → Jawaban form** → jawab pertanyaan umum sekali saja.
5. Klik **Cari loker baru** di Hari ini, atau nyalakan jadwal di Pengaturan → Otomatis.

## Fitur

| Halaman | Isi |
|---|---|
| Hari ini | Yang perlu kamu kerjakan sekarang: lamaran siap kirim, interview, follow-up, situs yang minta login. Di bawahnya posisi lamaran kamu dan loker baru yang cocok |
| Loker | Hasil pencarian + skor + skill yang cocok dan kurang + yang perlu diwaspadai. **Tambah loker** untuk loker dari teman atau recruiter |
| Lamar | Perintah untuk ditempel ke Claude Code, Codex, atau Antigravity. Asisten membuat CV dan mengisi form di Chrome kamu. Kamu yang klik kirim |
| Lamaran | Papan atau daftar per tahap, bisa digeser. **Kirim** menunjukkan langkah asisten dan kapan dia butuh kamu. **Kabar dari email** berisi balasan yang dicatat asisten |
| Persiapan interview | Riset perusahaan (dengan sumber), pitch 60 detik, pertanyaan + jawaban dari CV kamu, pertanyaan untuk ditanyakan balik, catatan gaji |
| Analitik | Terkirim, dibalas, lanjut tahap, offer, per minggu, dan skill yang sering diminta tapi belum ada di CV |
| Detail loker → Pesan | Draft follow-up, terima kasih, pesan ke recruiter, nego gaji. Tidak pernah dikirim otomatis |
| Profil dan CV | CV utama, data diri, dan jawaban form. CV per lamaran bisa jadi tab di Google Docs atau PDF |
| Extension Chrome | Isi form lamaran di situs mana pun (Greenhouse, Lever, Workday, Ashby, situs perusahaan) dari profil, jawaban form, dan CV utama, lalu lampirkan CV-nya. Kolom tanpa data ditandai oranye; begitu kamu isi, jawabannya disimpan untuk lamaran berikutnya. Tidak pernah klik kirim. Lihat [extension/README.md](../extension/README.md) |

## Hemat tenaga & kuota

- **Filter sebelum scoring** (Pengaturan → Saringan): *Pengalaman maksimal yang diminta* membaca "3+ years of experience" / "minimal 3 tahun pengalaman", dan *Buang level ini* membuang Mid-Senior/Director yang lolos filter LinkedIn. Tombol *Cek dulu*, lalu *Lewati N loker*, menerapkannya ke lowongan lama yang belum kamu cek.
- **Performa query**: tiap kata kunci di Pengaturan menampilkan jumlah job, rata-rata & skor terbaik, dan berapa yang ≥ threshold shortlist. Query lemah ditandai.
- **Fakta kandidat** (Profil dan CV → Data diri: kota sekarang, mau relokasi, kota lain, bisa mulai, level English) dikirim ke scoring & tailoring dan mengalahkan isi CV/portfolio (mis. kota lama).
- **Easy Apply**: *Bantu isi semua Easy Apply* di Lamaran → Kirim membuka form LinkedIn satu per satu dan mengisinya; tetap kamu yang klik kirim.
- **Notifikasi Telegram** (Pengaturan → Notifikasi): setelah pipeline menghasilkan lamaran baru, bot mengirim daftar + link ke halaman Kirim.

## Pilih asisten

Semua kerjaan AI (nilai loker, baca dan tulis CV, surat, riset interview) dikerjakan satu asisten pilihan kamu, pakai langganan kamu sendiri. Pilih di **Pengaturan → Asisten AI**, atau lewat terminal:

```bash
pnpm tj assistant          # asisten yang dipakai sekarang
pnpm tj assistant codex    # ganti: claude, codex, atau antigravity
```

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Pasang | `npm install -g @anthropic-ai/claude-code` | `npm install -g @openai/codex` | [petunjuk](https://antigravity.google/docs/cli) |
| Login | `claude auth login` | `codex login` | `agy` |
| Dipakai TrackJob untuk nilai loker dan bikin CV | Ya | Ya | Belum |
| Akses file saat dipanggil TrackJob | Nilai loker: tidak ada. CV dari portfolio: hanya folder itu. | Tidak ada. Isi portfolio ditempel ke prompt. | Belum bisa dibatasi |
| Chrome milik kamu, dari sesi asisten | Ekstensi Claude | Ekstensi Codex | `/browser` di IDE atau CLI |
| Skill `job-hunt` dan `job-day` di repo ini | Ya | Ya | Ya |

Isi loker datang dari internet dan bisa berisi perintah titipan. Karena itu TrackJob tidak menjalankan Antigravity sendiri sampai akses filenya bisa dibatasi. Kamu tetap bisa membuka repo ini di Antigravity dan memakai skill-nya, sambil memakai API key untuk nilai loker.

Setelah ganti asisten, klik **Cek koneksi** di Pengaturan → Asisten AI, atau jalankan `pnpm check`. Keduanya mencoba satu panggilan kecil, jadi login yang kedaluwarsa ketahuan.

## Model AI via API

Buka **Pengaturan → Asisten AI**:

1. Di **Pakai API key sendiri**, klik **Tambah key** dan tempel key-nya.
2. Pilih **API key** pada *Nilai loker dan pesan pendek pakai*, pada *CV, surat, dan riset pakai*, atau keduanya.
3. Isi alamat API dan nama model untuk bagian yang dipakai.
4. Klik **Simpan**, lalu uji masing-masing model di **Lanjutan**.

Scraping tidak memakai AI. Writing memakai endpoint `/responses` milik provider; interview prep mengaktifkan web search saat endpoint dan model mendukungnya. Satu API key dipakai bersama oleh lightweight tasks dan writing/research. Nilainya dienkripsi dengan AES-256-GCM memakai `TRACKJOB_SECRET_KEY` dan tidak dikirim kembali ke browser. `TRACKJOB_AI_API_KEY` bisa dipakai sebagai override server-side.

## Aturan main yang sengaja dibuat

- **Tidak pernah submit otomatis.** Apply assistant membuka LinkedIn di browser yang terlihat, mengisi form, upload CV, lalu berhenti di tombol *Submit application* (disorot oranye). Kamu yang klik. Ini menjaga akun LinkedIn kamu aman dari deteksi bot dan memastikan tiap lamaran kamu cek.
- **Scraping tanpa login.** Pencarian lowongan pakai endpoint publik LinkedIn (yang dipakai saat logout), jadi akunmu tidak terlibat. Ada jeda acak antar request (Pengaturan → Otomatis).
- **CV tidak dikarang.** Prompt tailoring melarang menambah skill, angka, jabatan, atau tanggal yang tidak ada di sumber bukti. Setiap CV hasil tailor menampilkan daftar "apa yang diubah" untuk kamu cek.

## Tailoring CV (skill `job-apply-cv`)

Kalau **Pengaturan → Asisten AI → Lanjutan → Folder portfolio** diisi, tailoring memakai skill `job-apply-cv` dari repo itu (aset dibaca langsung, jadi update di sana langsung kepakai):

1. Model writing memecah lowongan jadi requirement atomik (must / nice / responsibility / tiap tool) → keyword persis ejaan lowongan, status `covered` atau `gap`.
2. CV2 ditulis dari `assets/content-library.json` + contoh `assets/examples/*.json`; fakta tambahan di `src/data/` dilampirkan sebagai evidence terbatas saat memakai Codex atau API, atau dibaca lewat tool lokal saat memakai Claude.
3. Render PDF (layout CV2, identik dengan `build-cv.mjs`) → checker (port `check-cv.mjs`): semua keyword requirement `covered` harus muncul, headline/fileName/lang/batas halaman cocok.
4. Gagal → ronde perbaikan otomatis (default maks 3) sampai PASS.
5. Hasil: PDF di `data/cv/job-<id>/doc-<id>/<fileName>.pdf`, cover letter, dan draft email lamaran kalau lowongan minta apply via email (di bagian Pesan, tidak pernah dikirim otomatis).

Halaman detail loker menampilkan coverage, gap (diminta tapi tidak ada buktinya → tidak dimasukkan), requirement map, dan editor JSON (simpan = render ulang + cek ulang). Folder kosong = perilaku lama (tailor master CV dari Profile).
- **Data dipisahkan per akun.** Semua query memakai `owner_id`; tabel juga memiliki Row Level Security untuk akses lewat Supabase API.

## Akses global / self-host

TrackJob sekarang memakai Supabase Auth, jadi URL publik selalu meminta login Google. Cloudflare Tunnel masih bisa dipakai untuk mengakses proses Node di laptop tanpa membuka port router.

```
HP ──https──► Cloudflare ──► Tunnel ──► laptop 127.0.0.1:3210 (TrackJob → Supabase login)
```

**1. Tunnel** (sekali, browser terbuka untuk izinkan cloudflared di akun Cloudflare-mu):

```bash
pnpm tunnel:setup jobs.domainkamu.com
```

**2. Supabase redirect URL** — tambahkan `https://jobs.domainkamu.com/auth/callback` ke redirect allow list.

**3. Jalan:**

```bash
pnpm online      # build + web (3210) + worker + tunnel + caffeinate (Mac tidak sleep)
```

**Atau sebagai service background (disarankan)** — web, worker, tunnel, dan caffeinate jalan via launchd, lepas dari terminal, auto-restart kalau crash/setelah sleep, dan auto-start saat login:

```bash
pnpm service install    # build + pasang & jalankan service
pnpm service restart    # setelah ubah kode: rebuild + restart web & worker
pnpm service status
pnpm service logs       # log di ~/Library/Logs/TrackJob
pnpm service uninstall
```

Jangan jalankan `pnpm online`/`pnpm start` bersamaan dengan service (bentrok port 3210).

Catatan:
- Laptop harus menyala dan tidak sleep. `caffeinate` mencegah idle-sleep selama `pnpm online` jalan; menutup lid tetap membuat Mac tidur kecuali dicolok charger + monitor eksternal.
- "Bantu isi Easy Apply" yang diklik dari HP membuka browser **di laptop**.
- Untuk pemakaian lokal biasa, `pnpm dev` tetap seperti sebelumnya.
- Deploy di host Node yang persistent jika ingin worker, Playwright, PDF, dan file CV tersedia bersama web app. Vercel-only tidak cukup tanpa service worker dan shared file storage terpisah.

## Data

Data terstruktur berada di Supabase Postgres:

- `settings`, `jobs`, `documents`, `events`, `prep`, `tasks`, `answers`
- Semua row memiliki `owner_id` dan terhapus otomatis saat user dihapus.
- Worker memakai transaction pooler dan mengklaim task atomik dengan `FOR UPDATE SKIP LOCKED`.

File runtime masih berada di folder `data/` pada mesin worker:

- `cv/` — PDF CV & cover letter hasil generate
- `browser-profile/<owner-id>/` — sesi login LinkedIn per akun untuk apply assistant
- `trackjob.db` — backup SQLite lama setelah migrasi; tidak lagi dipakai app

## Struktur kode

```
supabase/migrations/       Schema Postgres, index, RLS, dan task queue
src/lib/db.ts              Koneksi transaction pooler Supabase Postgres
src/lib/supabase/          Supabase Auth server client + session refresh
src/lib/config.ts          Skema semua setting (zod) — tambah opsi baru di sini
src/lib/scraper/linkedin.ts Scraper LinkedIn guest API
src/lib/llm/assistants.ts  Pilih asisten (Claude, Codex, Antigravity) dan cek koneksinya
src/lib/llm/claude.ts      Wrapper `claude -p` (subscription), output terstruktur via JSON schema
src/lib/llm/codex.ts       Wrapper `codex exec`, tanpa alat baca file
src/lib/llm/lightweight.ts Router tugas ringan: asisten atau API model
src/lib/llm/openai-compatible.ts  Klien `/chat/completions` untuk OpenAI-compatible API
src/lib/llm/openai.ts      Klien OpenAI-compatible Responses API untuk writing/research
src/lib/llm/writing.ts     Router CV/research: asisten atau API-compatible provider
src/lib/llm/prompts.ts     Prompt: parse CV, scoring, tailoring, prep, pesan
src/lib/pipeline.ts        Orkestrasi scrape → score → tailor, prep, apply
src/lib/apply/linkedin.ts  Apply assistant (Playwright, semi-otomatis)
src/lib/cv/                Template CV ATS-friendly → PDF; cv2.ts = layout + checker job-apply-cv, portfolio.ts = loader aset skill
src/worker/index.ts        Worker: antrean task + jadwal cron
src/app/                   Halaman dashboard (Next.js)
```

Menambah sumber lowongan baru (JobStreet, Glints, …): buat scraper di `src/lib/scraper/` yang menghasilkan objek job yang sama, lalu panggil dari `scrape()` di `pipeline.ts`.

## Troubleshooting

- **Task tetap "queued"** → worker tidak jalan. Pakai `pnpm dev` (bukan `pnpm web`).
- **"… CLI not found"** → pasang asistennya, lihat [Pilih asisten](#pilih-asisten). **"… not logged in" atau 401** → jalankan perintah login asisten itu di terminal.
- **API error 401** → ganti API key di Pengaturan → Asisten AI. **404/model not found** → cek base URL dan model ID persis dari provider.
- **LinkedIn rate-limit (HTTP 429/999)** → naikkan jeda di Pengaturan → Otomatis → Lanjutan, kurangi halaman per kata kunci di Pengaturan → Kata kunci → Lanjutan, coba lagi nanti.
- **Apply assistant tidak menemukan tombol** → selector LinkedIn kadang berubah; browser dibiarkan terbuka supaya kamu bisa lanjut manual.
