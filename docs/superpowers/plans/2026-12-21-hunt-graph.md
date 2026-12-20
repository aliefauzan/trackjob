# Hunt Graph Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A `/hunt` page in TrackJob that draws every job hunt (button, schedule or terminal) as a live node graph with per-node numbers, Run buttons and Stop.

**Architecture:** The pipeline writes structured events (`hunt_runs`, `hunt_events`) through an optional reporter next to the existing `progress(msg)` callback. The hunt that `pnpm hunt` does moves into `src/lib/hunt/run.ts` and runs in-process for both the CLI and a new worker task. The page polls events and folds them into node states with a pure reducer shared with tests.

**Tech Stack:** Next.js 16 (App Router, route handlers), React 19, Tailwind 4, postgres.js on local Supabase, tsx scripts, vitest, `@xyflow/react` (new).

**Spec:** `docs/superpowers/specs/2026-12-20-hunt-graph-design.md` (read it first; section numbers below refer to it).

## Global Constraints

- Work on a new branch `feat/hunt-graph` cut from the current branch `feat/local-job-hunt`. Never push.
- Migration file: `supabase/migrations/202612210001_hunt_graph.sql`. Apply with `cd ~/trackjob-local && supabase migration up`. Never `supabase db reset` (wipes the user's jobs).
- RLS on new tables mirrors `public.tasks` (`owner_id`).
- Callers that pass no reporter behave exactly as today (default `noopReporter`).
- Terminal output of `pnpm hunt`, `pnpm scrape`, `pnpm refilter`, `pnpm enrich:linkedin`, `pnpm enrich:ads` keeps every existing line, including `LOGIN_NEEDED <site>`, `LOGIN_OK <site>`, `Done: {json}` and the "Best matches" list. New lines may be added.
- No code path turns on Firecrawl or any paid source. No Run button on `linkedin_login`, `threads_login`, `firecrawl`.
- One active run at a time across button, schedule and terminal. A run whose last event is older than **10 minutes** is dead and releases the lock.
- Stop is cooperative: checked between pages, sources and steps; no job half-written; browsers closed. Terminal prints `STOPPED <runId> by user from the Hunt page`.
- Polling interval while a run is active: **1000 ms**. Shortlist size default **15**.
- Side nav: "Hunt" (lucide `Workflow`) first in FLOW in `src/app/layout.tsx`; steps renumber 1 Hunt, 2 Find jobs, 3 Apply, 4 Track.
- Run `pnpm typecheck && pnpm test && pnpm lint` green at the end of every task.

## Review Focus

1. **Two starts at once** (double-click Run, or button + `pnpm hunt` within a second): exactly one run starts; the other gets HTTP 409 / the "Another hunt is running" line. Test in Task 1 (`acquireRun` in one transaction) and Task 5 (route returns 409).
2. **Process killed mid-run** (`kill -9`, laptop sleep): the page shows "no signal since hh:mm" and the lock frees after 10 minutes. Test in Task 1 (`isRunDead`) and Task 1 reducer test (dead run → `stale`).
3. **Stop during a slow wait** (LinkedIn `politeDelay`, headless Chrome page load): run ends `stopped` within one page, browser closed, summary still printed. Test in Task 4 (`runHunt` with a stop flag set mid-scrape).
4. **A whole source fails** (JobStreet 403 on both paths): that node is `failed` with the message, later sources still run, per-node invariant holds for the rest. Test in Task 2.
5. **Page opened late on a long run** (ATS over 24 companies → thousands of events): state rebuilt from paged events equals state built live. Test in Task 1 (fold in pages == fold all) and Task 5 (`after` paging, limit 1000).

---

### Task 1: Schema, run store, event reducer

**Files:**
- Create: `supabase/migrations/202612210001_hunt_graph.sql`
- Create: `src/lib/hunt/types.ts`, `src/lib/hunt/store.ts`, `src/lib/hunt/state.ts`, `src/lib/hunt/reporter.ts`
- Test: `src/lib/hunt/state.test.ts`, `src/lib/hunt/reporter.test.ts`
- Modify: `src/lib/repo.ts` (`NewJob` + `insertJob` accept optional `hunt_run_id`, `source_node`)

**Interfaces:**
- Produces (`types.ts`):
  - `type NodeId = "start" | "linkedin_guest" | "linkedin_login" | "remote" | "kalibrr" | "jobstreet" | "glints" | "web" | "threads" | "threads_login" | "ats" | "boards" | "gigs" | "firecrawl" | "refilter" | "enrich" | "rate" | "shortlist" | "expire" | "tailor_notify"`
  - `type RunKind = "hunt" | "pipeline" | "scrape" | "source" | "refilter" | "enrich" | "rate"`; `type RunOrigin = "button" | "schedule" | "terminal"`
  - `type RunStatus = "running" | "done" | "failed" | "stopped"`
  - `type NodeStatus = "off" | "idle" | "queued" | "running" | "done" | "warn" | "failed" | "rate_limited" | "login_needed" | "skipped" | "stopped"`
  - `type EventKind = "state" | "progress" | "count" | "job" | "error" | "login_needed" | "rate_limited" | "sub"`
  - `interface HuntEvent { id: number; run_id: number; node: NodeId; kind: EventKind; data: Record<string, unknown>; at: string }`
  - `interface NodeCounts { seen: number; inserted: number; known: number; duplicates: number; filtered: number; errors: number }`
  - `interface NodeView { status: NodeStatus; now: string | null; counts: NodeCounts; reasons: Record<string, number>; subs: Record<string, Partial<NodeCounts> & Record<string, number>>; jobs: number[]; lastError: string | null; startedAt: string | null; endedAt: string | null; extra: Record<string, unknown> }`
  - `interface HuntRun { id: number; kind: RunKind; origin: RunOrigin; task_id: number | null; params: Record<string, unknown>; status: RunStatus; started_at: string; finished_at: string | null; last_event_at: string; stop_requested: boolean; totals: Record<string, unknown> }`
- Produces (`store.ts`): `acquireRun(kind, origin, params, taskId?): Promise<HuntRun>` (throws `RunBusyError` with `.run`), `appendEvents(runId, events: Omit<HuntEvent,"id"|"run_id"|"at">[]): Promise<void>` (also bumps `last_event_at`), `listEvents(runId, afterId, limit = 1000): Promise<HuntEvent[]>`, `getRun(id)`, `listRuns(limit = 20)`, `activeRun(): Promise<HuntRun | null>` (ignores dead runs), `requestStop(runId)`, `isStopRequested(runId): Promise<boolean>`, `finishRun(runId, status, totals)`.
- Produces (`state.ts`): `foldEvents(events: HuntEvent[], prev?: GraphState): GraphState` where `GraphState = { lastId: number; nodes: Partial<Record<NodeId, NodeView>> }`; `isRunDead(lastEventAt: string, now: Date): boolean` (10 min); `emptyNode(): NodeView`.
- Produces (`reporter.ts`): `interface NodeReporter { state(s: NodeStatus, note?: string): void; progress(text: string): void; count(key: keyof NodeCounts, n?: number, reason?: string): void; sub(name: string, key: string, n?: number): void; job(jobId: number): void; error(msg: string): void }`; `interface Reporter { runId: number | null; node(id: NodeId): NodeReporter; checkStop(): Promise<void>; flush(): Promise<void> }`; `noopReporter: Reporter`; `dbReporter(runId: number): Reporter` (buffers, flushes every 500 ms and on `flush()`); `class StopRequested extends Error`.

Migration: tables `hunt_runs` and `hunt_events` with the fields above (`hunt_events.data jsonb`, index `(run_id, id)`), `hunt_runs` index `(owner_id, status, id)`; `alter table jobs add column hunt_run_id integer references hunt_runs(id) on delete set null, add column source_node text`. `acquireRun` locks with `pg_advisory_xact_lock(hashtext('hunt:'||owner_id))` inside `sql.begin`, then checks `activeRun`, then inserts.

- [ ] **Step 1: Write failing tests** in `state.test.ts`:
  - `count events add up`: events `count seen×3, inserted×1, known×1, duplicates×1` on `jobstreet` → `nodes.jobstreet.counts` = `{seen:3, inserted:1, known:1, duplicates:1, filtered:0, errors:0}`.
  - `filtered reasons tally`: two `count filtered` with reason `"title excluded"` and one with `"too old"` → `reasons` = `{"title excluded":2,"too old":1}`.
  - `fold in pages equals fold all`: 2500 generated events folded as one array vs. folded in pages of 1000 via `prev` → deep equal.
  - `state transitions`: `state running` then `state done` → status `done`, `endedAt` set; `rate_limited` event → status `rate_limited`.
  - `isRunDead`: last event 9 min ago → false; 11 min ago → true.
  - In `reporter.test.ts`: `noopReporter` methods do not throw and `checkStop()` resolves; `dbReporter` with mocked `store.appendEvents` and `isStopRequested → true` makes `checkStop()` reject with `StopRequested`.
- [ ] **Step 2:** `pnpm vitest run src/lib/hunt` → FAIL (modules missing).
- [ ] **Step 3:** Implement `types.ts`, `state.ts`, `reporter.ts`, `store.ts`, migration, and the `NewJob` fields.
- [ ] **Step 4:** `pnpm vitest run src/lib/hunt` → PASS. Apply migration: `cd ~/trackjob-local && supabase migration up` → lists `202612210001_hunt_graph`. Smoke: `pnpm -s tsx -e` script that calls `acquireRun` twice under the owner → second throws `RunBusyError`; then `finishRun` → `activeRun()` is null.
- [ ] **Step 5: Commit** `feat(hunt): run store, events, reducer and reporter`.

---

### Task 2: Report from the scrape, per source

**Files:**
- Create: `src/lib/hunt/ingest.ts`, Test: `src/lib/hunt/ingest.test.ts`
- Modify: `src/lib/pipeline.ts` (`scrape`, `scrapeLinkedinSession`, `scrapeRemoteBoards`, `scrapeExtraSources`, `ScrapeStats`), `src/lib/scraper/sources.ts` (`fetchExtraSources`)

**Interfaces:**
- Consumes: Task 1 `Reporter`, `NodeId`, `NewJob.hunt_run_id/source_node`.
- Produces:
  - `scrape(progress: Progress, overrides?: ScrapeOverrides, reporter?: Reporter): Promise<ScrapeStats>` (reporter defaults to `noopReporter`).
  - `ScrapeStats` gains `known: number` and `reasons: Record<string, number>`; existing keys unchanged.
  - `fetchExtraSources(cfg, keywords, window, progress, onSource?: (node: NodeId, jobs: SourceJob[], errors: string[]) => Promise<void>)`: when `onSource` is given, it is awaited after each source with that source's jobs and errors (and the return value stays as today for other callers).
  - `ingestSourceJobs(node: NodeId, jobs: SourceJob[], ctx: { cfg: SearchConfig; keywords: string[]; stats: ScrapeStats; reporter: Reporter; runId: number | null }): Promise<number[]>` returns new job ids; it holds the body of today's per-job loop in `scrapeExtraSources` (keyword/window/age drops count as `filtered` with reasons `"no keyword in title"`, `"outside posted window"`, `"too old"`; `jobExists` counts `known`).
- Source → node mapping in `fetchExtraSources`: Kalibrr→`kalibrr`, JobStreet→`jobstreet`, Glints→`glints`, Firecrawl→`firecrawl`, agent-reach web→`web`, agent-reach threads→`threads`, Threads (your login)→`threads_login`, Career boards→`ats` (sub per company), Job boards→`boards` (sub per board), Hiring posts→`gigs`. LinkedIn guest loop → `linkedin_guest`; session fallback → `linkedin_login`; remote boards → `remote` (sub per board, from the existing `stats.boards` counts).
- Node `extra` (via a `state` event's `data`): `linkedin_guest` `{ requests, rateLimitedAt: query | null }`; `linkedin_login` and `threads_login` `{ searchesUsed, maxSearches }`; `start` `{ within, flags, origin, database: "up" }`.
- Invariant per node: `seen === inserted + known + duplicates + filtered` (fetch failures go to `errors` and are not jobs).
- `reporter.checkStop()` is called before each LinkedIn page, before each source, and before each ATS company; `LoginNeededError` → node `login_needed`; `RateLimitedError` on guest → `linkedin_guest` `rate_limited`, then the existing session fallback.

- [ ] **Step 1: Write failing tests** in `ingest.test.ts` (mock `@/lib/repo`):
  - `invariant holds`: 6 jobs (1 known, 1 dup, 1 no keyword, 1 old, 2 new; one new filtered by `filterReason`) → counts `{seen:6, inserted:1, known:1, duplicates:1, filtered:3}` and `seen === inserted+known+duplicates+filtered`.
  - `insert carries run and node`: `insertJob` called with `hunt_run_id: 7, source_node: "jobstreet"`.
  - `source failure isolated` (Review Focus 4): `fetchExtraSources` with JobStreet throwing and Glints returning 2 jobs, using `onSource` → `onSource("jobstreet", [], ["JobStreet: …"])` and `onSource("glints", [2 jobs], [])` both called, in order.
- [ ] **Step 2:** `pnpm vitest run src/lib/hunt/ingest.test.ts` → FAIL.
- [ ] **Step 3:** Implement `ingestSourceJobs`, the `onSource` callback, reporter calls in `scrape` and its helpers, new `ScrapeStats` fields; set `source_node` on LinkedIn inserts too.
- [ ] **Step 4:** Tests PASS; `pnpm vitest run src/scripts/scrape.test.ts src/lib/scraper` still PASS. Live check: `pnpm -s scrape --only kalibrr --within day` prints the same lines as before plus `Done:` with `known` and `reasons`.
- [ ] **Step 5: Commit** `feat(hunt): per-source scrape events and counts`.

---

### Task 3: Re-check and fill descriptions as library functions

**Files:**
- Create: `src/lib/refilter.ts`, `src/lib/enrich.ts`
- Modify: `src/scripts/refilter.ts`, `src/scripts/enrich-linkedin.ts`, `src/scripts/enrich-full-ads.ts` (thin wrappers: parse flags, `runAsOwner`, call lib, print)
- Test: `src/lib/refilter.test.ts`

**Interfaces:**
- Consumes: Task 1 `Reporter`.
- Produces:
  - `refilterJobs(opts: { days: number; sinceHours: number; dry: boolean; open: boolean; checkLinkedin: boolean; runId?: number | null }, progress: Progress, reporter?: Reporter): Promise<{ checked: number; tally: Record<string, number>; unchanged: number }>`; when `runId` is given it re-checks only `jobs.hunt_run_id = runId`.
  - `enrichLinkedin(opts: { all: boolean }, progress, reporter?): Promise<{ attempted: number; updated: number; closed: number; missing: number; rateLimited: boolean }>`
  - `enrichAds(opts: { limit: number }, progress, reporter?): Promise<{ attempted: number; updated: number; closed: number; failed: number }>`
  - All report to node `refilter` / `enrich` (sub rows `linkedin`, `ads`) and call `checkStop()` per job.
- Scripts keep their flags and every console line; the lines move to `progress` calls that the wrapper prints with `console.log`.

- [ ] **Step 1: Write failing test** `refilter.test.ts` (mock db + `fetchDetail`): rows `[old, filtered-title, closed-linkedin, fine]` → `tally` = `{"too old":1, "<reason>":1, "no longer accepting applications":1}`, `unchanged` = 1, and with `dry:true` no `update` query runs.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Move the logic; wrappers call it.
- [ ] **Step 4:** Test PASS. Output check: `pnpm -s refilter --dry --since-hours 2` before and after the change on the same data → same lines (diff only in timing).
- [ ] **Step 5: Commit** `refactor(hunt): refilter and enrich as library functions`.

---

### Task 4: One hunt, run from the CLI and the worker; Stop; pipeline reporting

**Files:**
- Create: `src/lib/hunt/run.ts`, Test: `src/lib/hunt/run.test.ts`
- Modify: `src/scripts/hunt.ts` (wrapper), `src/scripts/scrape.ts`, `src/scripts/refilter.ts`, `src/scripts/enrich-*.ts` (acquire a terminal run, or use `HUNT_RUN_ID` if set), `src/lib/types.ts` (`TaskType` + `"hunt" | "hunt_source" | "refilter" | "enrich" | "signin"`), `src/worker/index.ts`, `src/lib/pipeline.ts` (`runPipeline` reports `expire`, sources, `rate`, `tailor_notify`; `scoreJobs` accepts a reporter)

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `interface HuntOptions { within: string; score: boolean; refilter: boolean; top: number; scrapeExtra: string[] }` (defaults `week`, `true`, `true`, `15`, `[]`; `scrapeExtra` = flags after `--`, Threads on unless `--only`/`--linkedin`, as in today's `hunt.ts`).
  - `runHunt(opts: HuntOptions, progress: Progress, reporter: Reporter): Promise<HuntSummary>` with `HuntSummary = { status: RunStatus; perSource: Record<string, number>; best: { id: number; title: string; company: string; location: string; score: number | null; source: string }[] }`. Steps in order: `start` (database check) → scrape (on a guest 429 the rest runs without LinkedIn, as today) → `refilter` (this run's jobs) → `enrich` → `rate` (this run's new unrated ids; skipped states "Claude CLI is logged out" / "worker is already rating (task #n)") → `shortlist` (`best` = top N, same query as today).
  - On `StopRequested`: remaining nodes `skipped`, run `stopped`, progress line `STOPPED <runId> by user from the Hunt page`, summary still returned.
  - Worker task payloads: `hunt` `{ options: HuntOptions }`; `hunt_source` `{ node: NodeId, within }`; `refilter` `{}`; `enrich` `{}`; `score` unchanged plus `{ huntRun: true }`; `signin` `{ site: "threads" | "linkedin" }` spawns `pnpm -s signin <site>` and reports `LOGIN_OK` to the node. `EXCLUSIVE` gains `hunt`, `hunt_source`, `refilter`, `enrich`.
  - Every worker run of these types calls `acquireRun(kind, origin, params, task.id)`; origin `schedule` for the cron-started `pipeline`, else `button`.
  - `hunt.ts` prints the same lines as today; on `RunBusyError` it prints `Another hunt is running (run #<id>, started <hh:mm> from the <origin>). Not starting.` and exits 1.

- [ ] **Step 1: Write failing tests** in `run.test.ts` (mock `scrape`, `refilterJobs`, `enrich*`, `scoreJobs`, store):
  - `steps run in order and report states` → reporter saw `start→scrape sources→refilter→enrich→rate→shortlist` each `running` then `done`.
  - `stop mid-scrape` (Review Focus 3): `checkStop` rejects on its 2nd call → result `status:"stopped"`, `refilter/enrich/rate/shortlist` reported `skipped`, progress got `STOPPED 7 by user from the Hunt page`, `finishRun(7,"stopped",…)` called.
  - `--no-score` → `rate` `skipped`; no `scoreJobs` call.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement `runHunt`, the wrappers, worker cases, pipeline reporting.
- [ ] **Step 4:** Tests PASS. Live: `pnpm hunt --no-score --within day -- --only kalibrr` → same output shape as before, run visible via `pnpm -s tsx -e` `listRuns(1)` with status `done`. Second terminal started while it runs → "Another hunt is running" and exit 1.
- [ ] **Step 5: Commit** `feat(hunt): shared hunt runner, worker tasks, stop`.

---

### Task 5: Hunt API and node catalog

**Files:**
- Create: `src/lib/hunt/catalog.ts`, Test: `src/lib/hunt/catalog.test.ts`
- Create: `src/app/api/hunt/runs/route.ts` (GET), `src/app/api/hunt/runs/[id]/events/route.ts` (GET), `src/app/api/hunt/runs/[id]/stop/route.ts` (POST), `src/app/api/hunt/run/route.ts` (POST)
- Test: `src/app/api/hunt/run/route.test.ts`

**Interfaces:**
- Consumes: Tasks 1, 4.
- Produces:
  - `interface NodeDef { id: NodeId; label: string; column: 0 | 1 | 2 | 3 | 4 | 5; on: boolean; onNote?: string; runnable: boolean; paid: boolean; settingsHref: string | null }`
  - `graphNodes(cfg: SearchConfig, kind: RunKind | null): NodeDef[]` — `runnable` false for `linkedin_login`, `threads_login`, `firecrawl`, and for any node with `on: false`; `firecrawl` `paid: true` and present only if on; `threads` `on: true, onNote: "on for hunts"` when `kind === "hunt"` and off in Settings; `expire` and `tailor_notify` only when `kind === "pipeline"`.
  - `GET /api/hunt/runs` → `{ active: HuntRun | null; runs: HuntRun[]; nodes: NodeDef[] }` (nodes for the active run's kind, else `"hunt"`).
  - `GET /api/hunt/runs/[id]/events?after=<id>` → `{ run: HuntRun; events: HuntEvent[]; dead: boolean }`, max 1000 events per call, ordered by id.
  - `POST /api/hunt/run` body `{ action: "hunt" | "source" | "refilter" | "enrich" | "rate" | "signin"; node?: NodeId; options?: Partial<HuntOptions>; site?: "threads" | "linkedin" }` → 202 `{ taskId }`; 409 `{ error, run }` when `activeRun()` is set; 400 when `node` is not runnable.
  - `POST /api/hunt/runs/[id]/stop` → 202; 404 if the run is not active.

- [ ] **Step 1: Write failing tests**:
  - `catalog.test.ts`: firecrawl off → absent; firecrawl on → `paid:true, runnable:false`; `linkedin_login.runnable === false`; Threads off in Settings + kind `hunt` → `on:true, onNote:"on for hunts"`; kind `scrape` → `on:false`; `expire` only for `pipeline`.
  - `route.test.ts` (mock store/repo): active run → 409 with `run.id` (Review Focus 1); `{action:"source", node:"firecrawl"}` → 400; `{action:"hunt"}` with no active run → 202 and `enqueueTask("hunt", …)` called once.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement catalog and routes (auth as other `src/app/api` routes do).
- [ ] **Step 4:** Tests PASS. `curl -s 127.0.0.1:3000/api/hunt/runs | head -c 400` with the dev server up returns JSON with `nodes`.
- [ ] **Step 5: Commit** `feat(hunt): hunt API and node catalog`.

---

### Task 6: `/hunt` page, graph canvas, side nav

**Files:**
- Create: `src/app/hunt/page.tsx` (server: initial runs + nodes), `src/components/hunt/hunt-graph.tsx` (client canvas), `src/components/hunt/hunt-node.tsx`, `src/components/hunt/hunt-header.tsx`, `src/components/hunt/hunt-list.tsx` (narrow screens), `src/components/hunt/use-hunt-events.ts`
- Modify: `src/app/layout.tsx` (FLOW item, running dot), `package.json` (`@xyflow/react`)

**Interfaces:**
- Consumes: Task 5 API, Task 1 `foldEvents`, `isRunDead`, `NodeView`, `NodeDef`.
- Produces: `useHuntEvents(runId: number | null): { run: HuntRun | null; graph: GraphState; dead: boolean }` (polls every 1000 ms while `run.status === "running"`, pages with `after` until fewer than 1000 come back, stops when the run ends).

What the page must show (spec §2–§5, §9, §10):
- Columns: start | sources (pipeline order) | refilter | enrich | rate | shortlist; `expire` before sources and `tailor_notify` after shortlist on pipeline runs. Off nodes small and grey with a Settings link. Firecrawl with a "$ paid credits" badge.
- Node collapsed: status chip + stripe color, the main number (`inserted` for sources), one-line `now`. Expanded: all counts, top 3 reasons, sub rows, last error, duration, delta vs previous finished run of the same kind, job list linking `/jobs/<id>` (fetch titles via an existing jobs endpoint or include them in `job` event data — implementer's choice).
- Wires labeled with the upstream `inserted`, animated while upstream is `running`.
- Rate node: `n of total`, percent, ETA, failed, score histogram in buckets of 10. Shortlist: per-source new counts + top 15.
- Header: status, elapsed, total new, run picker (last 20), Run hunt with options (within 6h/day/week/month, rate on/off, re-check on/off, top N), Stop. Run buttons disabled with a hover reason while a run is active (409 message).
- `login_needed` node: "Open login window" → `POST /api/hunt/run {action:"signin", site}`; after `LOGIN_OK` the node offers Run again (only on runnable nodes).
- Dead run: header says "no signal since hh:mm".
- Positions saved in `localStorage` key `hunt-graph-layout`; "Tidy" resets. Below `md` breakpoint render `hunt-list.tsx` instead of the canvas.
- Side nav: FLOW gets `{ href: "/hunt", step: 1, label: "Hunt", short: "Hunt", icon: Workflow }`, others renumber; while `activeRun()` is set the item shows a pulsing dot instead of a count.

- [ ] **Step 1:** `pnpm add @xyflow/react`; add the FLOW item; build the page and components.
- [ ] **Step 2:** `pnpm typecheck && pnpm lint` → clean.
- [ ] **Step 3: Browser check** (dev server via `preview_start` `trackjob`, open `http://127.0.0.1:3000/hunt`): sidebar shows Hunt first; with no active run the graph shows the last run's final state; console has no errors.
- [ ] **Step 4: Live check:** press Run hunt with within `day`, rate off, `--only kalibrr,jobstreet` equivalent options → nodes light in order, counts rise, wires animate, Stop ends it as `stopped` within one page. Start `pnpm hunt --no-score --within day -- --only kalibrr` in a terminal → the page picks it up within 2 s. Resize to 375 px → list view.
- [ ] **Step 5: Commit** `feat(hunt): hunt graph page and side nav`.

---

### Task 7: Docs

**Files:**
- Modify: `docs/CLI.md` (hunt lock, Stop, `HUNT_RUN_ID`, new `Done:` keys), `README.md` (one paragraph + link to `/hunt`)
- Modify (outside the repo, not committed there): `/Users/af/af-data/CLAUDE.md` — under "Cara kerja harian TrackJob", one line: hunts started by Claude show live at `http://127.0.0.1:3000/hunt`; a busy lock prints "Another hunt is running".

- [ ] **Step 1:** Write the docs.
- [ ] **Step 2:** `pnpm typecheck && pnpm test && pnpm lint` → all green.
- [ ] **Step 3: Commit** `docs(hunt): document the hunt graph`.
