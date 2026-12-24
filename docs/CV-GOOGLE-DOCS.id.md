# Bikin CV per lowongan di Google Docs

Panduan ini untuk membuat CV khusus tiap lowongan, **dengan format CV General milikmu sendiri**. Tidak ada template baru: CV per lowongan selalu hasil duplikat tab CV General kamu, lalu isinya dipangkas dan disesuaikan dengan lowongan. Font, layout, dan urutan section tetap sama persis.

Bisa dikerjakan manual, atau dibantu Claude Code (bagian 5).

Lanjutan dari [SETUP-LOCAL.id.md](SETUP-LOCAL.id.md): lowongannya diambil dari TrackJob.

---

## 1. Siapkan Google Doc (sekali)

1. Buat satu Google Doc, misal **`CV_<NamaKamu>`**. Semua CV hidup sebagai **tab** di doc ini. Jangan bikin doc baru per lowongan.
2. Tab pertama: **`CV - General`**. Isi dengan CV umum kamu yang paling lengkap, dalam format yang kamu mau (boleh copy dari Word/PDF lama). Tab ini adalah **template + bank fakta**:
   - Formatnya jadi format semua CV per lowongan.
   - Isinya semua pengalaman, proyek, dan bullet yang **benar dan bisa dibuktikan**. Boleh lebih dari 2 halaman; nanti dipangkas per lowongan.
3. Buat **tab induk per jenis role** (kosong, hanya wadah), misal `Backend`, `Full-Stack`, `AI & Automation`, `Cloud & DevOps`, `Software Engineer (Junior/Graduate)`. CV per lowongan jadi subtab di bawah induk yang cocok.
4. Catat **ID doc** dari URL (`https://docs.google.com/document/d/<ID>/edit`) dan **tab id** tiap tab (klik tab, lihat `?tab=t.xxxx` di URL).

Struktur akhirnya:

```
CV_<NamaKamu>
├─ CV - General                  ← template + bank fakta
├─ Backend
│  ├─ CV - Tokopedia Backend
│  └─ CV - Gojek Backend v2
├─ Full-Stack
│  └─ CV - Xendit Full-Stack
└─ AI & Automation
```

### Sambungkan ke TrackJob

Di app: **Pengaturan → Asisten AI → CV disimpan di → Google Docs**, lalu tempel alamat tab CV General kamu (yang ada `?tab=t.…`). Simpan.
Lewat terminal: `pnpm tj docs link "<alamat itu>"`. Dokumennya tidak perlu dibuat publik; asisten membukanya lewat akun Google kamu di Chrome.

Setelah itu tiap halaman lowongan di TrackJob punya bagian **CV yang dikirim** untuk menyimpan link tab CV-nya (boleh tempel URL penuh atau cukup tab id `t.xxxx`).

Supaya skor kecocokan di TrackJob memakai CV yang sama: **File → Download → PDF** dari tab `CV - General`, lalu upload di TrackJob **Profil dan CV**.

---

## 2. Aturan isi CV per lowongan

1. **Format = CV General.** Jangan ganti font, ukuran, margin, urutan section, atau gaya heading.
2. **Maksimal 2 halaman**, diukur di Google Docs (bukan di PDF lokal; Docs merender sedikit lebih panjang).
3. **Maksimal 5 proyek**, pilih yang paling relevan dengan lowongan. Proyek yang sudah disebut di Experience tidak diulang di Projects.
4. **Tiap proyek 2–3 bullet**; pengalaman maksimal 3 bullet. Proyek yang cuma kuat untuk 1 bullet: buang proyeknya, jangan dipajang tipis.
5. **Bullet ringkas**: ±1 baris (≤ ~120 karakter), satu ide: apa yang dibangun + satu hasil/angka.
6. **Jangan mengarang.** Semua fakta harus sudah ada di `CV - General`. Boleh memangkas, mengurutkan ulang, dan memakai istilah dari lowongan **kalau memang benar** (mis. "REST API" → "RESTful microservices" hanya kalau memang begitu). Skill yang belum dimiliki tidak ditulis; jelaskan jujur di cover letter kalau perlu.
7. **Jangan timpa tab lama.** Update = tab baru (`... v2`). Tab lama dibiarkan.
8. **Nama tab:** `CV - <Perusahaan> <Role singkat>`, misal `CV - Tokopedia Backend`. Kalau sudah ada, tambah `v2`, `v3`.

---

## 3. Alur per lowongan (manual)

### 3.1 Baca lowongan

- Dari TrackJob: buka `http://127.0.0.1:3000/jobs/<id>`. Lihat deskripsi lengkap, **matched / missing skills**, dan red flag.
- Atau dari URL lowongan langsung (kalau halaman `/id/...` kosong, coba versi English).

Tulis daftar pendek: 5–10 **kata kunci wajib** (skill, tool, domain) dan 2–3 hal yang paling ditekankan.

### 3.2 Duplikat tab CV General

1. Di sidebar tab, arahkan kursor ke `CV - General` → klik **⋮ (Tab options)** → **Duplicate**.
2. Tab baru (`Copy of CV - General`) muncul. **Rename**: double-click nama tab → ketik `CV - <Perusahaan> <Role>` → Enter.
3. **Pindahkan jadi subtab**: drag tab itu ke atas baris tab induk yang cocok (drop di atas barisnya = jadi anak). Tutup (collapse) induk lain dulu supaya tidak nyasar jadi sub-subtab.
4. Cek **File → Page setup** tab baru sama dengan tab General (ukuran kertas dan margin).

### 3.3 Sesuaikan isi

Di tab baru, **hanya hapus, urutkan, dan pendekkan**:

1. Summary/headline (kalau ada): sesuaikan ke role, pakai kata kunci lowongan yang benar.
2. Experience: sisakan ≤ 3 bullet paling relevan per posisi.
3. Projects: sisakan ≤ 5 proyek paling relevan, 2–3 bullet masing-masing.
4. Skills: taruh skill yang diminta lowongan di depan; buang yang tidak relevan kalau butuh ruang.
5. Cari & ganti: **Cmd+Shift+H**, set cakupan ke **Tab saat ini** (default "Semua tab" ikut mengubah tab lain, termasuk General).

### 3.4 Cek

- **Jumlah halaman ≤ 2**: scroll ke akhir; indikator halaman harus "2 dari 2". Kalau halaman 3 hanya berisi paragraf kosong, hapus dengan Backspace di akhir dokumen.
- **Link** (email, LinkedIn, GitHub, portfolio) masih bisa diklik.
- Tidak ada sisa bullet dari role lain, typo nama perusahaan, atau tanggal salah.
- Baca sekali lagi dari kacamata recruiter: 3 bullet teratas langsung menjawab kebutuhan utama lowongan?

### 3.5 Simpan dan kirim

1. Buka tab CV-nya, lalu **File → Download → PDF**. Buka PDF-nya dan pastikan isinya hanya CV ini (bukan semua tab). Nama file: `CV_<Nama>_<Perusahaan>_<Role>.pdf`.
2. Di TrackJob, buka lowongan → bagian **CV yang dikirim** → tempel link tab (atau `t.xxxx`) → simpan.
3. Lamar sendiri. TrackJob dan Claude **tidak pernah submit** lamaran.

---

## 4. Cover letter (opsional)

Jadikan **subtab di bawah tab CV lowongan yang sama**, nama `Cover Letter - <Perusahaan>`. Aturan sama: hanya fakta dari `CV - General`, 3–4 paragraf, sebut 2–3 bukti paling relevan, jujur soal skill yang belum dimiliki.

---

## 5. Dibantu Claude Code

### 5.1 Persiapan

- **Claude Code** terpasang dan login (lihat SETUP-LOCAL).
- **Connector Google Docs/Drive** aktif di Claude (Settings → Connectors), login dengan akun Google pemilik doc. Dipakai untuk baca isi tab dan rename tab lewat API.
- **Browser bawaan** Claude Code (Claude desktop app → tab Code) sudah login Google. Dipakai untuk duplikat/pindah tab dan cek jumlah halaman.

### 5.2 Instruksi tetap untuk Claude

Buat folder kerja, misal `~/cv`, lalu file `~/cv/CLAUDE.md` (ganti placeholder `<...>`):

```markdown
# CV: selalu di Google Docs, selalu tab baru

Doc CV: https://docs.google.com/document/d/<ID>/edit
Template + bank fakta: tab `CV - General` (`t.<tabid>`).
Tab induk: Backend (`t.<..>`), Full-Stack (`t.<..>`), AI & Automation (`t.<..>`), ...

Setiap kali diminta bikin/update CV untuk lowongan:
1. Baca lowongan (URL atau `http://127.0.0.1:3000/jobs/<id>` di TrackJob). Ambil 5–10 kata kunci wajib.
2. Baca `CV - General` lewat `https://docs.google.com/document/d/<ID>/mobilebasic?tab=<tabId>` (get_page_text)
   atau connector Google Docs. Itu satu-satunya sumber fakta.
3. Duplikat tab `CV - General` (Tab options → Duplicate), rename jadi `CV - <Perusahaan> <Role>`
   (versi `v2` kalau nama sudah ada), pindahkan jadi subtab di bawah induk yang cocok.
   Kalau tidak ada induk yang cocok, bikin induk baru dengan nama role.
4. Di tab baru: hanya hapus, urutkan, pendekkan. Format (font, margin, heading) jangan diubah.
   Maks 2 halaman, maks 5 proyek, 2–3 bullet per proyek, maks 3 per pengalaman, bullet ≤ ~120 karakter.
5. Jangan mengarang skill, tool, angka, atau pengalaman. Kata kunci lowongan hanya dipakai kalau benar.
6. Cek: jumlah halaman di Docs ≤ 2, link masih bisa diklik, tidak ada sisa isi role lain.
7. Simpan link tab ke kartu "CV in Google Docs" di halaman lowongan TrackJob.
8. Jangan hapus/timpa tab lama, jangan bikin Google Doc baru, jangan submit lamaran.
9. Laporkan: link tab, bullet/proyek yang dibuang, kata kunci lowongan yang tidak bisa diklaim.
```

### 5.3 Pakai

Buka Claude Code di folder `~/cv`, lalu minta misalnya:

```text
Bikin CV untuk lowongan ini: http://127.0.0.1:3000/jobs/123
```

```text
Cari loker backend minggu ini, lalu bikin CV untuk 3 match teratas.
```

Setelah Claude selesai, **buka tab barunya dan baca sendiri** sebelum melamar.

### 5.4 Trik teknis (sudah teruji)

- **Baca isi tab** tanpa copy-paste: `https://docs.google.com/document/d/<ID>/mobilebasic?tab=<tabId>`. Cmd+A / Cmd+C di Docs tidak sampai ke clipboard agent.
- **Rename tab lewat API**: connector Google Docs `update_doc` → `updateDocumentTabProperties` dengan `tabProperties: {tabId, title}` dan `fields: "title"`.
- **Hapus/ganti teks per tab lewat API**: `read_doc` untuk dapat indeks, lalu `deleteContentRange` / `replaceAllText` dengan `tabId` (atau `tabsCriteria`) supaya tab lain tidak ikut berubah. Hapus dari indeks terbesar ke terkecil supaya indeks tidak bergeser.
- **Cari & ganti manual**: Cmd+Shift+H, cakupan **Tab saat ini**. Hindari Cmd+F untuk ini: bisa lompat ke tab lain.
- **Jumlah halaman**: scroll ke akhir dan lihat indikator "N dari N", atau cek `scrollHeight` elemen `.kix-appview-editor` (±2345 px ≈ 2 halaman A4).
- **Pindah tab jadi subtab**: drag baris tab ke atas baris induk. Collapse semua induk dulu. Cek hasil lewat `paddingLeft` `[role=treeitem]`: 8px = top-level, 24px = subtab, 40px = sub-subtab.
- **Link `mailto:` hilang** (kalau ada teks yang ditempel ulang): pasang lagi lewat `update_doc` → `updateTextStyle` dengan `link: {url: "mailto:..."}`, `fields: "link"`, dan `range` berisi `tabId`.
