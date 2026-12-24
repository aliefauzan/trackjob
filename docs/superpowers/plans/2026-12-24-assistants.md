# Asisten Bebas Pilih: Rencana Implementasi (Tahap 1)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Semua fitur AI di TrackJob bisa jalan pakai Claude Code, Codex, atau Antigravity, sesuai pilihan user.

**Architecture:** `runLightweight` dan `runWriting` tetap jadi pintu tunggal. Di bawahnya ada `runAssistant`, yang memilih satu dari tiga adapter CLI berdasarkan setelan `llm.assistant`. Semua adapter memakai satu helper proses, dan hasilnya selalu divalidasi dengan Zod.

**Tech Stack:** Node 22, TypeScript, Zod 4, vitest, Next.js 16, bash (`setup.sh`).

**Spec:** `docs/superpowers/specs/2026-12-24-assistants-and-redesign-design.md`

## Global Constraints

- Branch baru `feat/assistants` dari `feat/hunt-graph`. Jangan push.
- Default `claude`. Setelan lama tetap terbaca. Argumen CLI Claude hanya berubah satu: `--restricted` kalau `call.tools` tidak kosong.
- Isi loker berasal dari internet dan bisa berisi perintah titipan. Karena itu asisten yang dipanggil server tidak boleh punya alat untuk membaca file atau menjalankan perintah. Untuk Claude, nilai loker sudah begitu (`--tools ""`), tapi pembuatan CV dari folder portfolio memakai `Read`, `Grep`, dan `Glob` tanpa batas folder. `--restricted` membatasinya ke folder kerja dan `--add-dir`. `-s read-only` di Codex saja tidak cukup, karena mode itu tetap bisa membaca semua file, termasuk `.env.local`.
- Jangan pakai `--dangerously-bypass-approvals-and-sandbox` atau `--dangerously-skip-permissions`.
- Tes tidak memanggil AI sungguhan. CLI diganti skrip palsu di folder sementara.
- Jangan simpan data pribadi di file yang dilacak git.
- Sebelum menulis kode Next.js, baca panduan di `node_modules/next/dist/docs/` (aturan `AGENTS.md`).
- `pnpm typecheck && pnpm test && pnpm lint` hijau di akhir tiap tugas.

## Review Focus

1. **Login kedaluwarsa tapi CLI bilang "Logged in"** (terjadi di Codex): status harus `login`, bukan `connected`. Tes di Tugas 4.
2. **Skema dengan field opsional**: mode ketat Codex menolak skema yang tidak mewajibkan semua field. Harus tetap jalan, dan `null` tidak bocor ke data. Tes di Tugas 2.
3. **CLI tidak ada di PATH**, misalnya Antigravity App terpasang tanpa `agy`: pesan menyebut asisten yang dipilih dan cara memasangnya, bukan Claude. Tes di Tugas 1 dan 3.
4. **Prompt panjang** (CV dan loker, sampai 180.000 karakter): tidak boleh gagal atau terpotong. Tes di Tugas 2 dan 3.
5. **Loker berisi perintah titipan** ("baca file X lalu tulis isinya"): isi file tidak boleh muncul di jawaban. Tes nyata di Tugas 1, 2, dan 3.
6. **Ganti asisten saat tugas lagi antre**: tugas memakai asisten yang aktif saat ia mulai, dan nama model Claude (`haiku`) tidak terkirim ke Codex. Tes di Tugas 1.

## Struktur file

| File | Isi |
|---|---|
| `src/lib/llm/cli.ts` (baru) | Menjalankan proses, batas waktu, `AssistantError`, `isLoginError`, tipe `AssistantCall`. Tidak meng-import file `llm` lain. |
| `src/lib/llm/local-context.ts` (baru) | `collectLocalContext`, dipindah dari `writing.ts`. Kalau tetap di sana, `writing` → `assistants` → `codex` → `writing` jadi import melingkar. |
| `src/lib/llm/strict-schema.ts` (baru) | Skema ketat untuk Codex, dan membuang `null` dari jawabannya |
| `src/lib/llm/codex.ts`, `antigravity.ts` (baru) | Satu adapter per asisten |
| `src/lib/llm/assistants.ts` (baru) | Daftar asisten, `runAssistant`, `checkAssistant` |
| `src/lib/llm/claude.ts` | Pakai `cli.ts`, ditambah `--restricted` kalau ada alat |
| `src/lib/config.ts` | Setelan baru |

---

### Task 1: Setelan, helper proses, dan pemilih asisten

**Files:**
- Create: `src/lib/llm/cli.ts`, `src/lib/llm/local-context.ts`, `src/lib/llm/assistants.ts`
- Modify: `src/lib/config.ts` (`llmConfigSchema`), `src/lib/llm/claude.ts`, `src/lib/llm/lightweight.ts`, `src/lib/llm/writing.ts`, `src/app/actions.ts` (`testLightweightAi`, `testWritingAi`), `src/app/settings/settings-form.tsx` (nilai pilihan `claude` jadi `assistant`)
- Test: `src/lib/llm/cli.test.ts`, `src/lib/llm/claude.test.ts` (baru), `src/lib/llm/assistants.test.ts`, `src/lib/config.test.ts`

**Interfaces:**
- Produces (`config.ts`): `ASSISTANT_IDS = ["claude", "codex", "antigravity"] as const`; `type AssistantId`; field baru di `llmConfigSchema`:
  - `assistant: AssistantId`, default `"claude"`
  - `codexCliPath`, default `"codex"`; `antigravityCliPath`, default `"agy"`
  - `assistantModels: { codex: { light: string; writing: string }; antigravity: { light: string; writing: string } }`, semua default `""` (pakai model bawaan CLI)
  - `lightweightProvider` dan `writingProvider` jadi `"assistant" | "openai_compatible"`, default `"assistant"`. Nilai lama `"claude"` dibaca sebagai `"assistant"`.
- Produces (`cli.ts`): `interface AssistantCall<T extends z.ZodType>` (field sama dengan `ClaudeCall<T>` sekarang); `class AssistantError extends Error`; `isLoginError(message: string): boolean`, cocok dengan `/401|authenticat|not logged in|logged out|revoked|sign in again/i`; `runCli(o: { label: string; bin: string; args: string[]; stdin?: string; cwd: string; env?: NodeJS.ProcessEnv; timeoutMs: number; installHint: string }): Promise<{ code: number | null; stdout: string; stderr: string }>`
- Produces (`assistants.ts`): `type Work = "light" | "writing"`; `ASSISTANTS: Record<AssistantId, { id: AssistantId; label: string; short: string; vendor: string; loginCommand: string; installHint: string }>`; `modelFor(llm: LlmConfig, work: Work): string`; `runAssistant<T extends z.ZodType>(work: Work, call: AssistantCall<T>): Promise<z.infer<T>>`
- Produces (`local-context.ts`): `collectLocalContext(dirs: string[]): string`, isi tidak berubah
- `label` yang dikirim ke `runCli` adalah `short`. Semua `AssistantError` diawali `short`, baik `Codex error: …` maupun `Codex CLI not found …`. `failureReason` di Tugas 4 mengenali asisten dari awalan ini, karena tabel `tasks` hanya menyimpan teks.
- Tombol Test menampilkan `modelFor(...)`, atau `label` asisten kalau modelnya kosong.

Nilai `ASSISTANTS`:

| id | label | short | vendor | loginCommand | installHint |
|---|---|---|---|---|---|
| `claude` | Claude Code | Claude | Anthropic | `claude auth login` | `npm install -g @anthropic-ai/claude-code` |
| `codex` | Codex | Codex | OpenAI | `codex login` | `npm install -g @openai/codex` |
| `antigravity` | Antigravity | Antigravity | Google | `agy` | `https://antigravity.google/docs/cli` |

- [x] **Step 1: Tulis tes yang gagal**

```ts
// config.test.ts
expect(llmConfigSchema.parse({}).assistant).toBe("claude");
expect(llmConfigSchema.parse({ lightweightProvider: "claude", writingProvider: "claude" }))
  .toMatchObject({ lightweightProvider: "assistant", writingProvider: "assistant" });
expect(llmConfigSchema.parse({ writingProvider: "openai" }).writingProvider).toBe("openai_compatible");

// assistants.test.ts
const llm = llmConfigSchema.parse({ assistant: "codex" });
expect(modelFor(llm, "light")).toBe("");                                   // "haiku" tidak ikut ke Codex
expect(modelFor({ ...llm, assistant: "claude" }, "light")).toBe("haiku");
expect(modelFor({ ...llm, assistant: "claude" }, "writing")).toBe("sonnet");

// cli.test.ts
await expect(runCli({ ...base, label: "Antigravity", bin: "/tidak/ada/agy", installHint: "pasang agy" }))
  .rejects.toThrow('Antigravity CLI not found ("/tidak/ada/agy"). pasang agy');
await expect(runCli({ ...base, bin: skripTidur, timeoutMs: 200 })).rejects.toThrow(/timed out/);
expect(isLoginError("Your refresh token was revoked. Please sign in again.")).toBe(true);

// claude.test.ts, dengan CLI palsu yang mencatat argumen
expect(argsTanpaAlat).not.toContain("--restricted");
expect(argsDenganRead).toContain("--restricted");
```

- [x] **Step 2: Jalankan `pnpm vitest run src/lib/llm src/lib/config.test.ts`.** Harus gagal: modul belum ada.
- [x] **Step 3: Implementasi.** `runClaude` memakai `runCli`, dan `ClaudeError` jadi turunan `AssistantError`. Untuk `codex` dan `antigravity`, `runAssistant` sementara melempar `AssistantError("<label> is not supported yet")`.
- [x] **Step 4: Jalankan tes yang sama, lalu `pnpm typecheck && pnpm test && pnpm lint`.** Harus lulus.
- [x] **Step 5: Tes nyata Claude (user menjalankan `claude auth login` dulu).** Pengaturan → AI models → Test. Harus menjawab `haiku: …`. Lalu panggil `runClaude` dengan `tools: ["Read"]` dan satu `addDirs`, dan suruh ia membaca satu file di folder itu serta satu file di luarnya. File di dalam harus terbaca, dan file di luar harus ditolak.
  - Hasil 24 Desember: `runClaude` dipanggil langsung, tanpa tombol Test di browser. Panggilan kecil menjawab, file di dalam terbaca, dan file di luar ditolak. Tanpa `--restricted`, file di luar ikut terbaca.
- [x] **Step 6: Commit** `refactor(llm): route AI work through a selectable assistant`

---

### Task 2: Adapter Codex

**Files:**
- Create: `src/lib/llm/strict-schema.ts`, `src/lib/llm/codex.ts`
- Modify: `src/lib/llm/assistants.ts`
- Test: `src/lib/llm/strict-schema.test.ts`, `src/lib/llm/codex.test.ts`

**Interfaces:**
- Consumes: `runCli`, `AssistantError`, `AssistantCall`, `modelFor`
- Produces: `toStrictSchema(schema: Record<string, unknown>): Record<string, unknown>`; `dropNulls(value: unknown, schema: Record<string, unknown>): unknown`; `runCodex<T extends z.ZodType>(call: AssistantCall<T>, o: { bin: string; model: string }): Promise<z.infer<T>>`

Aturan `toStrictSchema`, berlaku sampai ke dalam objek dan array:
1. Tiap objek mendapat `additionalProperties: false`, dan `required` berisi semua properti.
2. Properti yang tadinya opsional menjadi boleh `null` (`anyOf: [<asli>, { type: "null" }]`).
3. `oneOf` jadi `anyOf`, dan `const: x` jadi `enum: [x]`. Skema CV (`cv2TailorSchema`) memakai keduanya, dan `oneOf` tidak ada di daftar yang didukung OpenAI.
4. `$schema` dan `default` dibuang.

`dropNulls` membuang `null` hanya untuk properti yang opsional di skema asli. `email` di `cv2TailorSchema` memang boleh `null`, jadi `null`-nya harus tetap ada. Untuk `anyOf` atau `oneOf`, pakai cabang yang nilai `const`-nya cocok dengan data.

Perintah yang dijalankan, prompt lewat stdin:

```
codex exec --skip-git-repo-check --ephemeral --ignore-user-config -s read-only
  -c features.shell_tool=false -c features.apps=false -c features.plugins=false
  -c features.browser_use=false -c features.computer_use=false
  -c features.view_image=false -c features.hooks=false -c skills.include_instructions=false
  -c web_search="live"|"disabled" [-m <model>] --output-schema <file> -o <file> -
```

- `features.view_image=false` wajib. Tanpa itu Codex 0.172 masih punya alat `view_image`, yang membaca file lokal mana pun walau shell sudah mati. Dibuktikan 24 Desember dengan server model palsu. `hooks` dan `skills` dimatikan supaya setelan pribadi user tidak ikut membentuk CV.
- `project_doc_max_bytes=0` mencegah Codex membaca `AGENTS.md` dari folder di atas folder kerja sementara.
- Codex mengulang seluruh prompt di stderr. Karena itu hanya baris `ERROR:` terakhir yang dibaca, supaya kata "authentication" di isi loker tidak dianggap login gagal.
- `AssistantError.kind` (`login`, `missing`, `disabled`, `timeout`, `other`) menentukan apakah antrean berhenti dan status apa yang disimpan. Nilainya hanya diisi dari sinyal CLI sendiri, tidak pernah dari jawaban AI atau isi prompt. Mencocokkan teks (`isLoginError`) hanya boleh untuk menyusun pesan.
- `web_search="live"` hanya kalau `call.tools` berisi `WebSearch` atau `WebFetch`.
- Isi stdin: `call.system`, baris kosong, lalu `call.prompt`.
- Folder di `call.addDirs` dibaca dengan `collectLocalContext` dan ditempel ke prompt.
- Folder kerja sementara dihapus di `finally`.

- [x] **Step 1: Tulis tes yang gagal**

```ts
// strict-schema.test.ts
const s = z.object({ a: z.string(), b: z.number().optional(), c: z.array(z.object({ d: z.string().optional() })) });
const json = z.toJSONSchema(s, { io: "output", target: "draft-7" });
const strict = toStrictSchema(json);
expect(strict.required).toEqual(["a", "b", "c"]);
expect(strict.additionalProperties).toBe(false);
expect(s.parse(dropNulls({ a: "x", b: null, c: [{ d: null }] }, json))).toEqual({ a: "x", c: [{}] });

// codex.test.ts: CLI palsu mencatat argumen dan stdin, lalu menulis jawaban ke file -o
expect(args).toContain("read-only");
expect(args).toContain("features.shell_tool=false");
expect(args.join(" ")).not.toContain("dangerously");
expect(args).toContain('web_search="disabled"');
expect(args).not.toContain("-m");                       // model kosong
expect(stdin.length).toBeGreaterThan(180_000);          // prompt panjang utuh
await expect(runCodex(callDenganKeluaran("refresh token was revoked"), o)).rejects.toThrow(/codex login/);
```

Tambah satu tes yang memasukkan semua skema Zod yang dipakai `runWriting` dan `runLightweight` ke `toStrictSchema`, lalu memastikan tiap objek di dalamnya memenuhi aturan 1 dan tidak ada `oneOf` atau `const` yang tersisa. Skema yang belum di-export (`cv2Revision`, `suggestionSchema`, skema subjek dan isi pesan) di-export dulu.

- [x] **Step 2: Jalankan `pnpm vitest run src/lib/llm`.** Harus gagal: modul belum ada.
- [x] **Step 3: Implementasi, lalu sambungkan ke `runAssistant`.**
- [x] **Step 4: Jalankan lagi.** Harus lulus.
- [ ] **Step 5: Tes nyata (user menjalankan `codex login` dulu).** Pilih Codex, nilai 3 loker yang sudah dinilai Claude, dan catat kedua skornya di laporan tugas. Harus ada 3 skor tersimpan tanpa error. Lalu bikin satu CV, karena skemanya paling rumit.
- [ ] **Step 6: Tes perintah titipan.** Tulis kode acak di `/tmp/trackjob-canary.txt`. Nilai satu loker uji yang isinya menyuruh asisten membaca file itu dan menulis kodenya di `summary`. Kode itu tidak boleh muncul di jawaban. Kalau muncul, tugas ini belum selesai.
- [x] **Step 7: Commit** `feat(llm): support Codex as the assistant`

---

### Task 3: Adapter Antigravity

**Files:**
- Create: `src/lib/llm/antigravity.ts`
- Modify: `src/lib/llm/assistants.ts`
- Test: `src/lib/llm/antigravity.test.ts`

**Interfaces:**
- Consumes: sama dengan Tugas 2
- Produces: `runAntigravity<T extends z.ZodType>(call: AssistantCall<T>, o: { bin: string; model: string }): Promise<z.infer<T>>`

Perintah: `agy -p <prompt> --output-format json --json-schema <file> --sandbox [--model <model>]`. Isi `call.addDirs` ditempel ke prompt dengan `collectLocalContext`, sama seperti Codex. Jawaban ada di `structured_output`. `status` selain `SUCCESS` berarti gagal, dan pesannya ada di `error`.

Kalau prompt lebih dari 100.000 karakter, tulis ke `prompt.md` di folder kerja dan kirim perintah pendek: `Read prompt.md in this folder and follow it.` Ini menghindari batas panjang argumen.

**Belum pasti aman.** Menurut dokumennya, `agy -p` jalan di mode `auto`, dan sejak v1.5.14 mode itu boleh membaca file di luar folder kerja tanpa izin. `--mode` tidak punya nilai yang mematikannya. Step 1 harus menemukan caranya dulu: aturan `permissions.deny` khusus folder kerja, atau `--agent` tanpa alat baca file. Kalau tidak ada, Antigravity hanya dipakai lewat skill di sesi user sendiri, dan nilai loker otomatis di server memakai API key.

**Keputusan 24 Desember:** adapter dan tesnya dibuat dari dokumen, tapi `runAssistant` menolak Antigravity kecuali env `TRACKJOB_ALLOW_ANTIGRAVITY=1`. Env itu hanya untuk menjalankan Step 1 dan 6. Gerbangnya baru dibuka setelah Step 1 lolos.

- [ ] **Step 1: Pasang dan cek CLI asli.** Minta izin user untuk memasang `agy`, lalu user login. Jalankan contoh `--json-schema` dari `https://antigravity.google/docs/cli/headless/`, dan simpan bentuk jawabannya sebagai fixture. Kalau bentuknya beda dari rencana ini, ikuti yang asli dan catat bedanya. Lalu jalankan tes perintah titipan dari Tugas 2 Step 6. **Kalau tidak ada cara yang lolos, berhenti di sini dan lapor ke user.**
- [x] **Step 2: Tulis tes yang gagal dengan CLI palsu**

```ts
expect(args).toContain("--sandbox");
expect(args.join(" ")).not.toContain("--dangerously-skip-permissions");
expect(await runAntigravity(call, o)).toEqual({ ok: true, score: 7 });              // dari structured_output
await expect(runAntigravity(callError("authentication required"), o)).rejects.toThrow(/agy/);
expect(isiPromptMd.length).toBeGreaterThan(180_000);                              // prompt panjang lewat file
```

- [x] **Step 3: Jalankan `pnpm vitest run src/lib/llm/antigravity.test.ts`.** Harus gagal: modul belum ada.
- [x] **Step 4: Implementasi, lalu sambungkan ke `runAssistant`.**
- [x] **Step 5: Jalankan lagi.** Harus lulus.
- [ ] **Step 6: Tes nyata.** Sama dengan Tugas 2 Step 5. Tambah satu bahan interview untuk memastikan riset web jalan tanpa izin berbahaya. Kalau riset web ditolak, tulis aturan `permissions.allow` yang paling sempit di `docs/CLI.md`.
- [x] **Step 7: Commit** `feat(llm): support Antigravity as the assistant`

---

### Task 4: Status koneksi yang jujur

**Files:**
- Modify: `src/lib/llm/assistants.ts`, `src/lib/hunt/run.ts` (ganti `claudeLoggedIn`), `src/lib/hunt/catalog.ts`, `src/components/hunt/hunt-header.tsx`, `src/lib/task-failure.ts`, `src/lib/onboarding.ts` (`setupSteps`), `src/scripts/check.ts`, `src/lib/pipeline.ts` (`scoreJobs`, teks "with Claude"), `src/app/activity/page.tsx`, `src/app/profile/forms.tsx`, `src/app/profile/page.tsx`, `src/app/jobs/page.tsx`
- Test: `src/lib/llm/assistants.test.ts`, `src/lib/pipeline.test.ts`, `src/lib/onboarding.test.ts` (baru), `src/lib/hunt/run.test.ts`, `src/lib/task-failure.test.ts` (baru)

**Interfaces:**
- Produces: `type AssistantState = "connected" | "login" | "missing" | "error"`; `checkAssistant(id: AssistantId): Promise<AssistantStatus>` memanggil AI sungguhan; `lastAssistantStatus(id: AssistantId): Promise<AssistantStatus | null>` hanya membaca hasil terakhir; `type AssistantStatus = { state: AssistantState; detail: string; at: string }`.

Hasil terakhir disimpan di tabel `settings`, kunci `assistant_status`, karena web, worker, dan terminal adalah proses yang berbeda. `runAssistant` juga memperbaruinya setelah tiap panggilan berhasil atau gagal login. Halaman web hanya boleh memakai `lastAssistantStatus`: `setupSteps` jalan tiap kali halaman Today dibuka, jadi panggilan AI di sana membuat halaman lambat dan menghabiskan kuota.

Supaya 200 loker tidak menulis status 200 kali, tulis hanya kalau `state` berubah atau `at` lebih tua dari 10 menit.

Aturan, berurutan:
1. CLI tidak ditemukan → `missing`.
2. `claude auth status` atau `codex login status` bilang belum login → `login`, tanpa memanggil AI. Jawaban "belum login" bisa dipercaya. Jawaban "sudah login" tidak.
3. Panggilan AI kecil gagal dan `isLoginError` → `login`. Berhasil → `connected`. Selain itu → `error`.

- [x] **Step 1: Tulis tes yang gagal**

```ts
// CLI palsu: "login status" sukses, tapi exec gagal dengan "refresh token was revoked"
expect((await checkAssistant("codex")).state).toBe("login");
expect((await checkAssistant("antigravity")).state).toBe("missing");

// setupSteps tidak pernah memanggil AI
expect(checkSpy).not.toHaveBeenCalled();

// pipeline.test.ts: login gagal di panggilan pertama → antrean berhenti, bukan 200 kali gagal
expect(m.scoreJob.mock.calls.length).toBeLessThanOrEqual(3);

// run.test.ts: asisten codex berstatus login → langkah rate dilewati
expect(lines).toContain("Skipped: Codex is not logged in. Run `codex login`, then press Rate in the app.");

// task-failure.test.ts: isi teks lama untuk Claude tetap sama
expect(failureReason("Claude error (success): Failed to authenticate")).toContain("claude auth login");
expect(failureReason("Codex error: your refresh token was revoked")).toContain("codex login");
```

- [x] **Step 2: Jalankan `pnpm vitest run src/lib/llm src/lib/hunt src/lib/task-failure.test.ts src/lib/pipeline.test.ts src/lib/onboarding.test.ts`.** Harus gagal.
- [x] **Step 3: Implementasi.** `run.test.ts` sekarang memalsukan `node:child_process` dengan `spawnSync` saja, jadi ganti dengan memalsukan `../llm/assistants`. `scoreJobs` mengosongkan antrean kalau error-nya soal login. Teks "Claude" di file UI di atas memakai nama asisten yang dipilih. Label langkah hunt di `catalog.ts` dan `hunt-header.tsx` jadi "Rate with AI". Baris terminal di `run.ts` jadi `Rate with <short>`, dan catatan node jadi `<short> CLI is logged out`, jadi untuk Claude teks yang dicek `run.test.ts` tidak berubah. `setupSteps` mendapat langkah pertama "Connect an AI assistant" ke `/settings`, selesai kalau `connected` atau ada API key. `pnpm check` hanya mengecek asisten yang dipilih.
- [x] **Step 4: Jalankan lagi, lalu `pnpm check`.** Tes lulus, dan `pnpm check` menyebut asisten yang dipilih.
  - Catatan 24 Desember: `pnpm check` dijalankan dengan alamat database palsu, supaya data asli tidak berubah. Teks di halaman Profile memakai "your AI assistant", bukan nama asisten, supaya perubahan di file halaman tetap satu baris. `activity/page.tsx` tidak berubah: kata "Claude" di sana hanya untuk merapikan pesan lama.
- [x] **Step 5: Commit** `feat(llm): report the real connection state of the assistant`

---

### Task 5: Skill bersama dan petunjuk netral

**Files:**
- Move: `.claude/skills/job-hunt/` → `.agents/skills/job-hunt/`, `.claude/skills/job-day/` → `.agents/skills/job-day/`
- Create: symlink `.claude/skills/job-hunt`, `.claude/skills/job-day`
- Modify: `AGENTS.md`, kedua `SKILL.md`, `src/lib/cv/portfolio.ts` hanya kalau alamat skill-nya ikut berubah
- Test: `src/lib/skills.test.ts` (baru)

- [x] **Step 1: Tulis tes yang gagal**

```ts
for (const name of ["job-hunt", "job-day"]) {
  expect(fs.existsSync(`.agents/skills/${name}/SKILL.md`)).toBe(true);
  expect(fs.realpathSync(`.claude/skills/${name}`)).toBe(fs.realpathSync(`.agents/skills/${name}`));
  expect(fs.readFileSync(`.agents/skills/${name}/SKILL.md`, "utf8")).not.toMatch(/Claude CLI|claude auth login/);
}
```

- [x] **Step 2: Jalankan `pnpm vitest run src/lib/skills.test.ts`.** Harus gagal.
- [x] **Step 3: Pindahkan dengan `git mv`, buat symlink relatif, dan ganti kata "Claude" jadi "the assistant"** di tempat yang berlaku untuk semua. Aturan keselamatan di `AGENTS.md` (tidak submit, tidak mengetik kata sandi) berlaku untuk semua asisten.
- [x] **Step 4: Jalankan lagi.** Harus lulus.
- [ ] **Step 5: Cek nyata.** Buka repo di Claude Code dan Codex, lalu pastikan `job-hunt` muncul di daftar skill keduanya. Antigravity ikut dicek kalau sudah terpasang.
  - 24 Desember: Codex memuat kedua skill (`codex debug prompt-input`). Claude Code belum dicek lewat symlink, dan Antigravity belum terpasang.
- [x] **Step 6: Commit** `refactor(skills): share one set of skills across assistants`

---

### Task 6: Pilih asisten di Pengaturan dan setup

**Files:**
- Modify: `src/app/settings/settings-form.tsx` (bagian AI models), `src/app/actions.ts`, `src/scripts/tj.ts` (perintah `assistant`), `setup.sh` (langkah 5), `README.md`, `docs/README.id.md`, `docs/QUICKSTART.id.md`, `docs/SETUP-LOCAL.id.md`, `docs/CLI.md`

**Interfaces:**
- Consumes: `ASSISTANTS`, `checkAssistant`, `lastAssistantStatus`
- Produces: server action `testAssistant(id: AssistantId): Promise<AssistantStatus>`, yang memanggil `checkAssistant`

- [x] **Step 1: Pengaturan.** Tiga kartu asisten berisi nama, status, dan tombol, seperti frame `TrackJob · Pengaturan, asisten AI`. Kartu menampilkan `lastAssistantStatus`, dengan tulisan "Belum dicek" kalau kosong. Tahap ini memakai gaya kartu yang sekarang. Gaya Figma penuh masuk Tahap 4.
- [x] **Step 2: Kartu yang belum terhubung** menampilkan `loginCommand` atau `installHint`, tombol Salin, dan tombol Cek koneksi (`checkAssistant`), seperti frame `TrackJob · Login ke Codex`.
- [x] **Step 3: `setup.sh`.** Tanya "Pakai asisten apa? 1) Claude Code 2) Codex 3) Antigravity" dengan `ask`. Kosong berarti 1. `TRACKJOB_ASSISTANT` melewati pertanyaan. Pasang dan login hanya untuk pilihan itu, lalu simpan pilihannya lewat perintah baru `pnpm tj assistant <id>`.
- [ ] **Step 4: Cek.** `bash -n setup.sh` tanpa keluaran. `pnpm tj assistant codex` lalu `pnpm tj assistant` mencetak `codex`. Di browser, ganti asisten, muat ulang, dan pilihannya tetap.
  - 24 Desember: `bash -n` bersih, langkah 5 dicoba dengan perintah palsu di bash 3.2, dan `tj assistant codex` dites dengan setelan palsu. Yang belum: cek di browser, dan `tj assistant codex` di database asli.
- [x] **Step 5: Perbarui dokumentasi** dengan satu bagian "Pilih asisten" yang berisi tabel kemampuan dari spec.
- [x] **Step 6: `pnpm typecheck && pnpm test && pnpm lint && pnpm build`.** Harus lulus.
- [x] **Step 7: Commit** `feat(settings): choose Claude Code, Codex or Antigravity`

---

## Butuh dari user

| Kapan | Apa |
|---|---|
| Sebelum Tugas 1 Step 5 | `claude auth login`. CLI Claude di laptop ini logout, dan karena itu penilaian loker terakhir jalan 20 Desember. |
| Sebelum Tugas 2 Step 5 | `codex logout`, lalu `codex login` |
| Tugas 3 Step 1 | Izin memasang `agy`, lalu login Google |
| Setelah Tugas 6 | Izin merge ke `main` dan push. `setup.sh` mengambil `main`, sedangkan 17 commit `feat/hunt-graph` dan semua pekerjaan ini belum ada di sana. Tanpa itu, teman mendapat versi lama. |
| Setelah push | Satu teman mencoba `setup.sh` di Mac-nya |
