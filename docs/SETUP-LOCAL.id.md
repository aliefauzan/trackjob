# TrackJob — Setup lokal dari nol sampai jalan (macOS)

> **Jalur cepat:** jalankan `./setup.sh ~/Downloads/cv.pdf`. Satu perintah itu mengerjakan langkah 1 sampai 6 di bawah. Lihat [QUICKSTART.id.md](QUICKSTART.id.md).
>
> File ini adalah jalur manual. Pakai kalau kamu mau memasang tiap bagian sendiri, atau kalau `setup.sh` gagal.

Panduan ini untuk memasang TrackJob di laptop baru, untuk orang baru, **tanpa akun Supabase cloud**: database Supabase jalan lokal di Docker, login otomatis, dan rating lowongan pakai asisten pilihan kamu: Claude Code atau Codex (langganan sendiri, tanpa API key).

Hasil akhirnya:

- Dashboard di `http://127.0.0.1:3000` (tanpa halaman login).
- Satu perintah `pnpm hunt` untuk scrape semua sumber, buang lowongan basi, lalu rating sesuai CV kamu.

Waktu setup: ±30–45 menit (paling lama download Docker image).

---

## 0. Gambaran singkat

| Komponen | Jalan di mana | Port |
|---|---|---|
| Web (Next.js) + worker | `~/trackjob`, `pnpm dev` | 3000 |
| Supabase lokal (Postgres, Auth, Studio) | Docker, folder `~/trackjob-local` | 55621 (API), 55622 (DB), 55623 (Studio) |
| Rating lowongan & tulis CV | CLI asisten: Claude Code (`claude`) atau Codex (`codex`) | – |
| Scrape Glints/JobStreet | headless Google Chrome (Playwright) | – |

Supabase lokal sengaja dipisah ke `~/trackjob-local`, **bukan** di dalam repo. `supabase/config.toml` di repo milik deployment cloud penulis asli; kalau `supabase start` dijalankan di `~/trackjob`, yang naik stack lain dan bentrok port 54322.

---

## 1. Pasang prasyarat

Butuh macOS dan [Homebrew](https://brew.sh).

```bash
brew install git node@22 supabase/tap/supabase
brew install --cask docker google-chrome
```

Kalau `node -v` belum ≥ 22, tambahkan node@22 ke PATH sesuai petunjuk `brew info node@22`.

Aktifkan pnpm (versinya dikunci di `package.json`):

```bash
corepack enable
```

Pasang **Claude Code** dari https://claude.com/claude-code, lalu login (butuh langganan Claude Pro/Max):

```bash
claude auth login
claude auth status
```

Pakai Codex? Pasang dan login ini sebagai gantinya (butuh paket ChatGPT yang punya Codex):

```bash
npm install -g @openai/codex
codex login
```

Setelah langkah 5 selesai, simpan pilihannya dengan `pnpm tj assistant codex`. Perbandingan asisten ada di [Pilih asisten](README.id.md#pilih-asisten).

Buka **Docker Desktop** sekali, selesaikan onboarding-nya, dan biarkan jalan:

```bash
open -a Docker
```

Cek semua siap:

```bash
node -v && pnpm -v && supabase --version && docker info >/dev/null && echo "Docker OK"
```

---

## 2. Clone repo dan install dependensi

```bash
git clone -b feat/local-job-hunt https://github.com/aliefauzan/trackjob.git ~/trackjob
cd ~/trackjob
pnpm install
pnpm exec playwright install chromium
```

> Kalau branch `feat/local-job-hunt` sudah di-merge ke `main`, `-b feat/local-job-hunt` boleh dihapus.

Pastikan kode sehat:

```bash
pnpm test
pnpm typecheck
```

---

## 3. Supabase lokal

### 3.1 Bikin folder stack terpisah

```bash
mkdir -p ~/trackjob-local
cd ~/trackjob-local
supabase init
```

Kalau ditanya soal setting VS Code / IntelliJ / Deno, jawab `N`.

### 3.2 Ganti nama project dan port

Nama `trackjob_local` dan port 556xx dipakai oleh `pnpm hunt` dan contoh `.env.local` di bawah.

```bash
cd ~/trackjob-local
sed -i '' -E 's/^project_id = .*/project_id = "trackjob_local"/; s/(port = )543([0-9]{2})/\1556\2/' supabase/config.toml
sed -i '' '/^\[analytics\]/,/^\[/ s/^enabled = true/enabled = false/' supabase/config.toml
grep -nE '^project_id|port = 556' supabase/config.toml
```

Output `grep` harus menunjukkan `project_id = "trackjob_local"` dan port 55621, 55622, 55620, 55629, 55623, 55624, 55627.

### 3.3 Sambungkan migration dari repo

```bash
cd ~/trackjob-local
rm -rf supabase/migrations
ln -s ~/trackjob/supabase/migrations supabase/migrations
ls supabase/migrations
```

### 3.4 Start

```bash
cd ~/trackjob-local
supabase start
```

Start pertama download image (bisa 5–15 menit). Setelah selesai, migration dari repo otomatis terpasang. Lihat URL dan key kapan saja dengan:

```bash
cd ~/trackjob-local && supabase status
```

Catat **Publishable key** (`sb_publishable_…`). Itu dipakai di langkah 5.

Container bernama `supabase_*_trackjob_local`. Selama Docker Desktop jalan, container ini ikut hidup lagi sendiri setelah restart laptop.

---

## 4. Bikin akun login lokal

Supabase lokal tidak punya Google OAuth, jadi pakai email + password.

1. Buka Supabase Studio: http://127.0.0.1:55623
2. **Authentication → Users → Add user → Create new user**.
3. Isi email (contoh `me@trackjob.localhost`, tidak perlu email asli) dan password. Centang **Auto Confirm User**.
4. Klik user yang baru dibuat, salin **User UID** (UUID).

---

## 5. Isi `.env.local`

```bash
cd ~/trackjob
openssl rand -base64 32   # salin hasilnya untuk TRACKJOB_SECRET_KEY
```

Buat file `~/trackjob/.env.local` (file ini di-`.gitignore`, jangan di-commit):

```dotenv
# Supabase lokal (~/trackjob-local)
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:55621
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_ISI_DARI_SUPABASE_STATUS
TRACKJOB_APP_URL=http://127.0.0.1:3000
SUPABASE_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:55622/postgres
SUPABASE_DB_POOL_SIZE=5

# Hasil openssl rand -base64 32
TRACKJOB_SECRET_KEY=ISI_RANDOM_32_KARAKTER

NEXT_PUBLIC_LINKEDIN_LOGIN_ENABLED=false

# Login lokal (akun dari langkah 4)
TRACKJOB_DEV_EMAIL_LOGIN=true
TRACKJOB_DEV_LOGIN_EMAIL=me@trackjob.localhost
TRACKJOB_DEV_LOGIN_PASSWORD=PASSWORD_DARI_LANGKAH_4
TRACKJOB_OWNER_ID=UUID_DARI_LANGKAH_4

# Lewati halaman login. Hanya aktif kalau URL Supabase dan host browser sama-sama localhost/127.0.0.1.
TRACKJOB_LOCAL_AUTO_LOGIN=true
```

Opsional (hanya kalau master CV kamu dibangun dari file data JS di balik Google Doc): `CV_MASTER_DATA_PATH`, `CV_DOC_URL`, `CV_DOC_MASTER_TAB`. Lihat `.env.example`.

---

## 6. Jalankan app

Pastikan Docker Desktop jalan, lalu:

```bash
cd ~/trackjob
pnpm dev
```

`pnpm dev` menjalankan web dan worker sekaligus. Buka http://127.0.0.1:3000. Kamu langsung masuk tanpa halaman login.

> Pakai `127.0.0.1`, bukan `localhost`, supaya cookie dan auto-login konsisten.

---

## 7. Isi data awal di app

Lakukan sekali, berurutan:

1. **Profile & CV** (`/profile`)
   - Upload master CV (PDF). Asisten akan mem-parse jadi JSON. Ini satu-satunya sumber fakta untuk CV yang di-tailor; TrackJob tidak mengarang skill, angka, atau pengalaman.
   - Isi **applicant details** (nama, email, telepon, kota, LinkedIn, GitHub, portfolio). Dipakai untuk isi form lamaran.
2. **Pengaturan** (`/settings`)
   - **Situs loker** dan **Kata kunci**: keyword pencarian (mis. `Backend Engineer`, `Golang`, `Full Stack`), lokasi, sumber yang aktif (LinkedIn, Glints, JobStreet, Kalibrr, remote boards, Threads, web search). **Firecrawl biarkan mati**: berbayar per kredit.
   - **Saringan**: judul/perusahaan yang di-skip, batas tahun pengalaman (`maxYearsRequired`), umur lowongan.
   - **Asisten AI**: pilih asisten (default Claude Code), lalu klik **Cek koneksi**. API OpenAI-compatible opsional.
   - **Otomatis**: jadwal cron dan ambang skor (opsional; `pnpm hunt` bisa dijalankan manual).
   - **Notifications** (Telegram) dan **CV tailoring**: opsional.
3. Simpan.

---

## 8. Cari kerja: `pnpm hunt`

Satu perintah untuk semuanya (app tidak perlu dibuka):

```bash
cd ~/trackjob
pnpm hunt
```

Butuh 10–30 menit. Urutannya:

1. Buka Docker kalau mati, tunggu database lokal siap.
2. Scrape lowongan seminggu terakhir: LinkedIn (guest API, tanpa login), Glints (headless Chrome), JobStreet (API, fallback headless Chrome kalau 403), Kalibrr, remote boards (Himalayas, We Work Remotely, RemoteOK, Remotive), web search (Exa), dan post Threads. Iklan JobStreet/Glints baru diambil versi lengkapnya.
3. `refilter`: buka posting baru, buang yang sudah tutup, terlalu lama, atau kena filter. Lengkapi deskripsi yang belum ada.
4. Rating lowongan baru dengan asisten pilihan kamu (dilewati kalau CLI-nya belum login).
5. Cetak lowongan baru per sumber dan match terbaik, dengan link `http://127.0.0.1:3000/jobs/<id>`.

Flag berguna:

| Flag | Efek |
|---|---|
| `--within day` / `6h` / `month` | rentang umur lowongan (default `week`) |
| `--no-score` | lewati rating AI |
| `--no-refilter` | lewati cek ulang posting |
| `--top 20` | jumlah match terbaik yang dicetak |
| `-- --linkedin` | hanya LinkedIn |
| `-- --only jobstreet,glints` | hanya sumber ini, LinkedIn dilewati (pilihan: threads, web, glints, jobstreet, kalibrr, remote, gigs) |
| `-- --kw "Golang,iOS"` | keyword sekali pakai |

Perintah satuan kalau perlu:

```bash
pnpm scrape --within week --threads
pnpm refilter --since-hours 24
pnpm enrich:linkedin
pnpm enrich:ads
```

Lanjutan di app: **Discover** (lowongan + skor) → **Approval Queue** (CV + cover letter hasil tailor) → **Tracker** (Applied → Offer) → **Interview Prep**. TrackJob **tidak pernah submit lamaran**; kamu yang klik Submit.

---

## 9. Opsional

**Browser extension** (isi form lamaran di ATS apa pun, tidak pernah submit): buka `chrome://extensions` → nyalakan *Developer mode* → *Load unpacked* → pilih folder `~/trackjob/extension`. Detail: `extension/README.md`.

**Jalan di background (launchd):**

```bash
pnpm service install    # juga: uninstall | restart | status | logs
```

**Skill `job-hunt` dan `job-day`**: sudah ada di `.agents/skills/` di repo ini. Buka `~/trackjob` di Claude Code, Codex, atau Antigravity, lalu ketik "cari loker".

---

## 10. Pemakaian harian

```bash
open -a Docker          # kalau Docker mati
cd ~/trackjob
pnpm hunt               # cari lowongan baru
pnpm dev                # buka dashboard di http://127.0.0.1:3000
```

Update ke versi terbaru:

```bash
cd ~/trackjob
git pull
pnpm install
cd ~/trackjob-local && supabase migration up
```

---

## 11. Troubleshooting

| Gejala | Penyebab | Solusi |
|---|---|---|
| Muncul halaman login, atau log `AuthRetryableFetchError: fetch failed` | Docker / Supabase lokal mati | `open -a Docker`, tunggu container `*_trackjob_local` naik (`docker ps`), refresh |
| `pnpm hunt`: "The database did not come up in 90s" | Stack belum pernah di-start atau port salah | `cd ~/trackjob-local && supabase start`; cek `.env.local` port 55621/55622 |
| `supabase start` bentrok port 54322 | Dijalankan di `~/trackjob` | Selalu jalankan dari `~/trackjob-local`; matikan stack lain dengan `supabase stop` di folder itu |
| Rating dilewati: "logged out" | CLI asisten belum login | `claude auth login` atau `codex login` |
| LinkedIn HTTP 429 | Rate limit | Tunggu, lalu `pnpm hunt -- --linkedin` nanti |
| JobStreet 403 / Glints kosong | Blokir bot | Script otomatis fallback ke headless Chrome; pastikan Google Chrome terpasang |
| PDF CV gagal dibuat | Chromium Playwright belum terpasang | `pnpm exec playwright install chromium` |
| Login gagal setelah ganti password | `.env.local` tidak sama dengan akun di Studio | Samakan `TRACKJOB_DEV_LOGIN_EMAIL` / `PASSWORD`, restart `pnpm dev` |

Reset total database lokal (**semua data hilang**, migration dipasang ulang):

```bash
cd ~/trackjob-local && supabase db reset
```

Setelah reset, ulangi langkah 4 (buat akun) dan perbarui `TRACKJOB_OWNER_ID` di `.env.local`.

---

## 12. Lanjut: bikin CV per lowongan

CV khusus tiap lowongan dibuat di Google Docs dengan format CV General kamu sendiri: [CV-GOOGLE-DOCS.id.md](CV-GOOGLE-DOCS.id.md).
