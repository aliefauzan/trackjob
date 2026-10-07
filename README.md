# TrackJob

Dashboard pribadi untuk cari kerja: scrape lowongan LinkedIn → nilai kecocokan dengan CV kamu → bikin CV + cover letter khusus per lowongan → bantu isi form lamaran → lacak prosesnya → siapkan interview.

Semua jalan **lokal** di laptop kamu. AI-nya pakai **langganan Claude kamu** lewat Claude Code CLI, jadi tidak perlu API key.

## Alur

```
Scrape LinkedIn ─► Filter (aturanmu) ─► Score vs CV (Claude) ─► Shortlist
      ─► Tailor CV + cover letter (PDF) ─► Approval Queue ─► Apply assistant (kamu klik Submit)
      ─► Tracker (Applied → Screening → Interview → Offer) ─► Prep pack otomatis saat masuk interview
```

## Setup (sekali)

Butuh: Node 22+, pnpm, dan [Claude Code](https://claude.com/claude-code) yang sudah login (`claude` lalu login dengan akun Claude kamu).

```bash
pnpm install
pnpm exec playwright install chromium
pnpm linkedin:login        # buka browser, login LinkedIn manual sekali (untuk apply assistant)
pnpm dev                   # web (http://localhost:3000) + worker
```

Lalu di dashboard:

1. **Profile & CV** → upload PDF atau paste CV. Jadikan ini versi *terpanjang* — semua proyek, bullet, dan skill. Tailoring hanya memangkas & menyusun ulang, tidak menambah.
2. **Profile & CV → Applicant details** → isi nomor HP, kota, ekspektasi gaji, dll (dipakai untuk isi form).
3. **Settings** → query pencarian, filter, threshold skor, jadwal.
4. **Answer Bank** → jawab pertanyaan screening umum sekali saja.
5. Klik **Run pipeline now** di Dashboard, atau nyalakan jadwal otomatis di Settings → Automation.

## Fitur

| Halaman | Isi |
|---|---|
| Dashboard | Ringkasan, top match, funnel (response/interview/offer rate), interview mendatang, follow-up yang jatuh tempo, **skill gap** paling sering diminta |
| Discover | Lowongan hasil scrape + skor + skill yang cocok/kurang + red flags. Tambah lowongan manual (JobStreet, referral, dll) |
| Approval Queue | Lamaran yang sudah di-tailor, tinggal review → Apply |
| Tracker | Kanban drag & drop per tahap. Kartu ditandai kalau sudah waktunya follow-up |
| Interview Prep | Riset perusahaan (web, dengan sumber), pitch 60 detik, pertanyaan + jawaban STAR dari CV kamu, pertanyaan untuk ditanyakan balik, checklist, catatan gaji |
| Job detail → Messages | Generate follow-up email, thank-you note, pesan ke recruiter, balasan negosiasi gaji |
| Answer Bank | Jawaban screening question. Pertanyaan baru yang ditemui apply assistant otomatis masuk sini |

## Aturan main yang sengaja dibuat

- **Tidak pernah submit otomatis.** Apply assistant membuka LinkedIn di browser yang terlihat, mengisi form, upload CV, lalu berhenti di tombol *Submit application* (disorot oranye). Kamu yang klik. Ini menjaga akun LinkedIn kamu aman dari deteksi bot dan memastikan tiap lamaran kamu cek.
- **Scraping tanpa login.** Pencarian lowongan pakai endpoint publik LinkedIn (yang dipakai saat logout), jadi akunmu tidak terlibat. Ada jeda acak antar request (Settings → Automation).
- **CV tidak dikarang.** Prompt tailoring melarang menambah skill, angka, jabatan, atau tanggal yang tidak ada di master CV. Setiap CV hasil tailor menampilkan daftar "apa yang diubah" untuk kamu cek.
- **Hanya bisa diakses dari laptop sendiri.** Server bind ke `127.0.0.1` dan tidak punya login — jangan expose ke jaringan.

## Online via Cloudflare (akses dari HP / mana saja)

App tetap jalan di laptop; Cloudflare Tunnel memberi URL publik dan Cloudflare Access jadi pintu login. Tidak ada port yang dibuka di router.

```
HP ──https──► Cloudflare Access (login email OTP) ──► Tunnel ──► laptop 127.0.0.1:3210 (TrackJob)
```

**1. Tunnel** (sekali, browser terbuka untuk izinkan cloudflared di akun Cloudflare-mu):

```bash
pnpm tunnel:setup jobs.domainkamu.com
```

**2. Access** — wajib sebelum online. Di [Zero Trust dashboard](https://one.dash.cloudflare.com):

1. *Access → Applications → Add an application → Self-hosted*
2. Application domain: `jobs.domainkamu.com`
3. Policy: **Allow**, Include → **Emails** → email kamu
4. Login method: **One-time PIN** (atau Google)
5. Simpan, lalu buka aplikasinya dan salin **Application Audience (AUD) Tag**
6. Team domain ada di *Settings → Custom Pages* (bentuknya `namatim.cloudflareaccess.com`)

**3. Isi `.env.local`:**

```bash
cp .env.example .env.local   # isi CF_ACCESS_TEAM_DOMAIN, CF_ACCESS_AUD, CF_ACCESS_ALLOWED_EMAILS
```

App juga memverifikasi token Access sendiri (`src/proxy.ts`): request dari tunnel tanpa token valid ditolak walaupun policy Access salah set. Kalau `.env.local` belum diisi, akses remote otomatis diblokir.

**4. Jalan:**

```bash
pnpm online      # build + web (3210) + worker + tunnel + caffeinate (Mac tidak sleep)
```

Catatan:
- Laptop harus menyala dan tidak sleep. `caffeinate` mencegah idle-sleep selama `pnpm online` jalan; menutup lid tetap membuat Mac tidur kecuali dicolok charger + monitor eksternal.
- "Apply with assistant" yang diklik dari HP membuka browser **di laptop**.
- Untuk pemakaian lokal biasa, `pnpm dev` tetap seperti sebelumnya.

## Data

Semua di folder `data/` (sudah di-.gitignore):

- `trackjob.db` — SQLite (lowongan, dokumen, timeline, prep, settings)
- `cv/` — PDF CV & cover letter hasil generate
- `browser-profile/` — sesi login LinkedIn untuk apply assistant (hapus folder ini untuk logout)

## Struktur kode

```
src/lib/config.ts          Skema semua setting (zod) — tambah opsi baru di sini
src/lib/scraper/linkedin.ts Scraper LinkedIn guest API
src/lib/llm/claude.ts      Wrapper `claude -p` (subscription), output terstruktur via JSON schema
src/lib/llm/prompts.ts     Prompt: parse CV, scoring, tailoring, prep, pesan
src/lib/pipeline.ts        Orkestrasi scrape → score → tailor, prep, apply
src/lib/apply/linkedin.ts  Apply assistant (Playwright, semi-otomatis)
src/lib/cv/                Template CV ATS-friendly → PDF
src/worker/index.ts        Worker: antrean task + jadwal cron
src/app/                   Halaman dashboard (Next.js)
```

Menambah sumber lowongan baru (JobStreet, Glints, …): buat scraper di `src/lib/scraper/` yang menghasilkan objek job yang sama, lalu panggil dari `scrape()` di `pipeline.ts`.

## Troubleshooting

- **Task tetap "queued"** → worker tidak jalan. Pakai `pnpm dev` (bukan `pnpm web`).
- **"Claude CLI not found" / 401** → jalankan `claude` di terminal dan login. Path CLI bisa diubah di Settings → AI.
- **LinkedIn rate-limit (HTTP 429/999)** → naikkan delay di Settings, kurangi pages per query, coba lagi nanti.
- **Apply assistant tidak menemukan tombol** → selector LinkedIn kadang berubah; browser dibiarkan terbuka supaya kamu bisa lanjut manual.
