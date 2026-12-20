# Hunt graph: a live node graph and control panel for the job hunt

Date: 2026-12-20 · Status: approved by the user 2026-12-21

## Intent

Today a job hunt (`pnpm hunt`, or "Search now" in the app) is a run of text lines in a terminal or one progress line in the sidebar. The user wants to **watch and control** the hunt as a node graph in the style of ComfyUI: every source is a node, the data flows along wires into re-checking, rating and a shortlist, and each node shows what it is doing and what it found.

The reference is the user's own dashboard in `~/dumpProject/ai-video-inthisworld/dashboard` (`index.html` + `server.mjs`): a canvas of nodes with ports and wires, a dot grid, zoom and a minimap, a colored status stripe per node, a "next step" highlight, a Run button per node, a live log and a Stop button.

What the user said:
- A control panel with Run buttons, not only a view.
- Numbers per node "as detailed as possible, as long as it stays clear".
- Build it inside the TrackJob app (approach A) and put it in the side nav.

## Goals

1. A new page `/hunt` in the TrackJob app, linked in the side nav.
2. Every hunt shows live in the graph, **whoever started it**: the Run button on the page, the scheduled pipeline in the worker, or `pnpm hunt` / `pnpm scrape` in a terminal (which is how Claude runs hunts for the user). Opening the page mid-run shows the current state.
3. Per node, the most detailed numbers the pipeline actually has, laid out so that the status of each node is readable at a glance and the detail is one click away.
4. Run buttons: the whole hunt, one source, re-check, fill descriptions, rate. A Stop button for a running hunt.
5. Past runs can be opened again (final state of each node) and compared with the previous run.

## Non-goals

- Editing source settings, queries or keywords on the graph. Nodes link to Settings → Job sources instead.
- Turning Firecrawl (paid credits) on or off. The graph only shows whether it is on, as saved in Settings.
- Applying, tailoring CVs or anything after the shortlist.
- A full canvas on a phone (see Mobile below).

## Anti-goals (a failure even if it works)

- **Numbers that disagree with the database or don't add up.** A node says "12 new" but those 12 jobs can't be found, or the flow from scrape to shortlist doesn't add up. Every count must come from the same place the pipeline counts it (see section 4a).
- A hunt that spends paid credits without the user seeing it.
- A run that cannot be stopped, or a Stop that leaves half-written state or orphan browser processes.
- A hunt started from the terminal that does not show on the graph.
- Breaking the terminal output of `pnpm hunt` / `pnpm scrape` that Claude and the user rely on, especially the `LOGIN_NEEDED <site>` / `LOGIN_OK <site>` lines and the final "Best matches" list.
- A graph so dense that the user cannot tell what is happening without reading every number.

## Constraints (from the project as it is)

- Next.js 16 app + a background worker (`src/worker/index.ts`) that claims rows from `public.tasks`; `MAX_PARALLEL = 2`; `pipeline`, `scrape` and `score` never run at the same time (`EXCLUSIVE`).
- Local Supabase (Postgres in Docker). Schema changes go in `supabase/migrations/` as a new dated SQL file, with RLS like the existing tables (`owner_id`).
- The sidebar already polls `GET /api/tasks` (TaskWatcher). Task progress today is a single free-text `progress` column.
- Order of work inside `scrape()` (`src/lib/pipeline.ts`): LinkedIn queries (guest) → on HTTP 429, LinkedIn with the user's login (`scrapeLinkedinSession`) → remote boards → `scrapeExtraSources`. The extra sources run **one after another** inside `fetchExtraSources` (`src/lib/scraper/sources.ts`): Kalibrr, JobStreet, Glints, Firecrawl, agent-reach (web + Threads), Threads with login, career boards (ATS), job boards (Dealls, Tech in Asia, Karirhub, MyCareersFuture), hiring posts (gigs). **Their jobs are collected into one list and only then inserted and filtered**, so per-source counts of new / duplicate / filtered do not exist yet. Inserting per source (or tagging each job with its source node before insert) is required.
- `pnpm hunt` runs `scrape`, `refilter`, `enrich:linkedin` and `enrich:ads` as **child processes** (`spawnSync`). The logic of `refilter`, `enrich-linkedin` and `enrich-full-ads` lives in each script's `main()`, not in `src/lib`.
- The repo is the user's fork (`origin` = `aliefauzan/trackjob`, `upstream` = `umarmuhdhor/trackjob`).
- Free sources only. No paid credits unless the user turns them on in Settings.
- Logins are always done by the user in a browser window (`pnpm signin <site>` opens one). Claude never types a password or a code.

## Which flow the graph draws

There are two "hunts" in the code today, and they do different work:
- `pnpm hunt` (`src/scripts/hunt.ts`): scrape (with Threads forced on via `--threads`) → refilter → `enrich:linkedin` + `enrich:ads` → rate this run's new ids → shortlist. Never tailors.
- The scheduled `pipeline` task (`runPipeline`): `expireStaleJobs` → scrape → score → auto-tailor CVs (`maxTailorPerRun`) → `notifyQueue`. No refilter, no enrich.

**Decision (Claude's call):** the graph is the `pnpm hunt` shape. A new worker task type `hunt` runs exactly what `hunt.ts` does (its logic moves into `src/lib`, and `hunt.ts` becomes a thin wrapper that calls it), and **Run hunt** on the page enqueues it, so a button hunt and a terminal hunt are the same thing. The scheduled `pipeline` keeps its current behavior and also reports to the graph: its runs show the shared nodes (sources, Rate, Shortlist), Re-check and Fill descriptions as `skipped`, and two extra nodes, "Expire stale" and "Auto-tailor + notify", drawn only on pipeline runs. Pointing the schedule at `hunt` instead is a later choice for the user, not part of this work.

Threads: like `pnpm hunt`, a hunt run searches Threads through agent-reach even if it is off in Settings. On a hunt run the Threads node is drawn as "on for hunts". On a plain `pnpm scrape` or pipeline run it follows Settings.

## Approaches considered

| | How | Trade-off |
|---|---|---|
| **A. Page in the TrackJob app (picked)** | Run buttons create worker tasks; the pipeline writes structured events to the database; the page polls them. | Most work (new tables, new task types, pipeline refactor, canvas in React). But hunts from the terminal show too, runs survive closing the tab, everything is in one app. |
| B. Separate server like inthisworld | A small Node server spawns `pnpm scrape --only X` etc. and streams their stdout. | Fastest, proven pattern. But counts are parsed from log text (fragile), terminal hunts are invisible, runs die with the server. |
| C. Events in the database, UI on a separate server | Backend work of A, UI of B. | Same backend cost as A, and the UI lives outside the app. |

The user picked **A**, and asked for a side-nav entry.

## Design

### 1. Side nav

New item **"Hunt"** (lucide icon `Workflow`) at the top of the FLOW group in `src/app/layout.tsx`, before "Find jobs"; the step numbers become 1 Hunt, 2 Find jobs, 3 Apply, 4 Track. It also appears in the mobile tab bar, which is built from the same list. While a hunt is running, the item shows a small pulsing dot instead of a count. *(Placement and label are Claude's call; easy to move.)*

### 2. The graph

```
            ┌ LinkedIn (guest) ─┐
            ├ LinkedIn (login) ─┤  ← only lit after a 429
            ├ Remote boards ×4 ─┤
  Start ────┼ Kalibrr ──────────┤
 (settings, ├ JobStreet ────────┼──▶ Re-check ──▶ Fill descriptions ──▶ Rate with Claude ──▶ Shortlist
  database) ├ Glints ───────────┤     (refilter)   (LinkedIn, ads)
            ├ Web search ───────┤
            ├ Threads ──────────┤
            ├ Career boards ×24 ┤
            ├ Job boards ×4 ────┤
            ├ Hiring posts ─────┤
            └ Firecrawl ($) ────┘  ← shown only if on in Settings
```

- Left to right, one column per stage; sources stacked in the order the pipeline runs them, so the lit node moves down the column as the scrape goes.
- Sources that are off in Settings are drawn as small grey "off" nodes with a link to Settings, so the user sees what is not being searched.
- Wires carry a count label (e.g. "34 new") and animate while the upstream node is running.
- Pan, zoom, minimap, drag nodes; positions saved in `localStorage`; a "Tidy" button resets the layout.
- Look follows TrackJob's existing UI (Tailwind, `card` class, its colors), borrowing from inthisworld the status stripe on the left of each node, port labels, and the "next/active" outline.

**Canvas library (Claude's call):** `@xyflow/react` (React Flow, MIT): pan/zoom/minimap/custom nodes are built in, which is a big part of what the inthisworld dashboard hand-rolls. Alternative: hand-roll SVG wires + absolutely positioned nodes like inthisworld, with no new dependency.

### 3. Node states

One state per node, shown as the stripe color and a chip: `off`, `idle`, `queued`, `running`, `done`, `done with warnings` (some errors but jobs saved), `failed`, `rate limited` (HTTP 429), `login needed`, `skipped` (e.g. `--no-score`, nothing new to rate), `stopped`.

### 4. What each node shows

Collapsed (default): state chip, the one most important number, and a one-line "now doing" while running. Expanded (click): everything below.

**Start**: posted-within window, flags of this run (score on/off, re-check on/off, `--only`), Docker/database status, who started it (button, schedule, terminal), start time, elapsed.

**Every source node**:
- Now doing: current query and page (e.g. `"Backend Engineer" in Indonesia — page 2/4`), or current company for career boards.
- Counts: seen · new (inserted, passed filters) · duplicates (already in TrackJob, or same company + title) · filtered, with the top 3 filter reasons and their counts · errors, with the latest error message.
- Duration, and the delta of "new" against the previous run of the same source.
- Sub-rows where the source has parts: remote boards per board (fetched / matched / inserted / skipped, which `stats.boards` already counts), career boards per company (collapsible list of 24), job boards per board.
- The list of new jobs from this source (title — company, score once rated), each linking to `/jobs/<id>`.

**LinkedIn (guest)** also: requests made, and whether it hit 429 (and at which query). **LinkedIn (login)**: searches used out of `sessionFallback.maxSearches`, and the account-risk note the user accepted. Same for **Threads (login)**, drawn as a sub-row of Threads.

**Login needed** state (Threads, LinkedIn): the node shows "Needs login" and a button **Open login window**, which enqueues a task that runs the same code as `pnpm signin <site>` and opens a browser window on the Mac. The user signs in there; when `LOGIN_OK` comes back, the node offers **Run again**. *(Claude's call; the alternative is to show the command to copy.)*

**Firecrawl**: drawn with a "$ paid credits" badge and the credits used this run, if the source reports them.

**Re-check (refilter)**: jobs checked, closed postings, too old, newly filtered (by reason), unchanged.

**Fill descriptions**: LinkedIn: attempted / filled / failed / 429. Ads (JobStreet, Glints): attempted / filled / failed.

**Rate with Claude**: rated n of total, percent, ETA (from `taskProgress`), failed, a small histogram of scores (0–100 in buckets of 10), and the states "Claude CLI is logged out" and "worker is already rating (task #n)".

**Shortlist**: new jobs this run per source, and the top 15 by score (score, title — company · location, source, link to `/jobs/<id>`), the same list `pnpm hunt` prints.

### 4a. What the numbers mean (Claude's call)

- **Source nodes show what happened at scrape time**: what that source saw, inserted, skipped as a duplicate and filtered in this run. They are frozen when the source finishes.
- **Later nodes show what they did to those jobs**: Re-check says how many of this run's new jobs it moved to skipped (and why), Rate says how many it rated and shortlisted. So the flow adds up along the wires: `34 new → re-check removed 5 → 29 rated → 8 shortlisted`.
- **Job lists on any node read the database live**, so a job's current stage and score are always right, and each list links to `/jobs/<id>`.
- To make this exact, `jobs` gets two nullable columns: `hunt_run_id` and `source_node` (the node that found it, e.g. `linkedin_guest` vs `linkedin_login`, `threads_web` vs `threads_login`, because `jobs.source` cannot tell those apart). Old rows stay null.
- `ScrapeStats` gains the counters it is missing, so that **seen = new + already in TrackJob + duplicates + filtered + errors** for every source: jobs already in TrackJob by external id (today they `continue` uncounted) get their own counter, separate from same-company-and-title duplicates; keyword, date-window and age drops count as filtered, with their reason. The final `Done: {json}` line of `pnpm scrape` gains these keys; existing keys keep their names and meaning.

### 5. Header bar

Run status and elapsed time; total new jobs; a run picker (this run, last 20 runs); **Run hunt** with options (posted within 6h / day / week / month, rate on/off, re-check on/off, how many top matches); **Stop**.

### 6. Run buttons and Stop

| Button | What it runs |
|---|---|
| Run hunt (header) | The whole hunt, as `pnpm hunt` does: scrape → re-check → fill descriptions → rate → shortlist. |
| Run (on a source) | Scrape that source only (`--only <source>` / `--linkedin`), then insert and filter as usual. No re-check or rating unless the user presses those. |
| Run (Re-check) | Refilter the jobs found in a chosen window (default: this run). |
| Run (Fill descriptions) | `enrich:linkedin` + `enrich:ads`. |
| Run (Rate) | Rate new unrated jobs. |
| Stop | Asks the running hunt to stop. |

- **One hunt at a time, from anywhere (Claude's call).** An active `hunt_runs` row is the lock: while any hunt, scrape, refilter, enrich or rate run is active (button, schedule or terminal), the Run buttons that would clash are disabled, with the reason on hover ("Hunt from terminal running since 14:02"). `pnpm hunt` / `pnpm scrape` started while the worker is hunting print a clear line and exit without starting (`Another hunt is running (run #12, started 14:02 from the button). Not starting.`). A run whose last event is older than 10 minutes is treated as dead and no longer holds the lock.
- **Which nodes get a Run button (from the user's existing rules):** every free source that is on. **No Run button** on LinkedIn (login) and Threads (login): the user accepted the account risk only for the fallback after HTTP 429, capped by `maxSearches`, so they stay fallback-only. **No Run button** on Firecrawl: it costs credits and the user's rule is no paid credits unless asked; it only runs inside a full hunt when it is on in Settings, as today.
- Every run, from any button, is a worker task, so it keeps going when the tab is closed.
- **Stop is cooperative:** the run checks `hunt_runs.stop_requested` between pages, between sources and between steps, finishes the job it is inserting, closes its browsers, and ends as `stopped`. No job is half written.
- **Stop also works on terminal runs (Claude's call)**, because terminal runs are how Claude runs hunts for the user. The child processes (`scrape`, `refilter`, enrich) check the same flag through `HUNT_RUN_ID`. The terminal prints `STOPPED <run id> by user from the Hunt page`, skips the remaining steps, and still prints the summary of what was saved, so Claude can read what happened.
- No button turns on a paid source. A source that is off in Settings has no Run button.

### 7. Data: runs and events

Two new tables (new migration):

- `hunt_runs`: id, owner_id, task_id (null for terminal runs), origin (`button`, `schedule`, `terminal`), params (json), status, started_at, finished_at, totals (json), stop_requested (bool).
- `hunt_events`: id, run_id, node (e.g. `linkedin`, `jobstreet`, `ats`, `refilter`, `rate`), kind (`state`, `progress`, `counts`, `job`, `error`, `login_needed`, `rate_limited`), data (json), at.

The pipeline gets an optional **reporter** next to the existing `progress(msg)` callback: `report(node, kind, data)`. The default reporter does nothing, so every caller that does not pass one behaves exactly as today. The free-text `progress` lines stay, so the terminal and the sidebar TaskWatcher keep working. Counts in events are taken from the same increments as `ScrapeStats`, so the graph and the database agree.

**Terminal runs:** `pnpm hunt` creates a `hunt_runs` row (origin `terminal`) and passes its id to its child processes in an env var (e.g. `HUNT_RUN_ID`); `pnpm scrape`, `refilter` and the enrich scripts write events to that run when the variable is set. A plain `pnpm scrape` without it creates its own run, so it also shows.

**Refactor needed:** move the logic of `refilter`, `enrich-linkedin` and `enrich-full-ads` out of their scripts' `main()` into `src/lib` functions, so the worker can run them as tasks and the scripts become thin wrappers. In `scrapeExtraSources`, insert and filter per source (or keep each job's source node) so per-source counts exist.

### 8. Live updates

The page polls `GET /api/hunt/<runId>/events?after=<lastEventId>` about once a second while a run is active, and stops polling when it ends. This matches how the sidebar already polls tasks and works through the Cloudflare tunnel. *(Claude's call; SSE is the alternative.)* A run that stopped sending events for a long time (crashed process) is shown as "no signal since hh:mm" instead of "running" forever.

### 9. Past runs

The run picker opens any of the last 20 runs and shows each node's final state and numbers. Deltas ("+5 vs last run") compare with the previous finished run. Old events can be pruned after N days *(builder's call on N)*.

### 10. Mobile

On narrow screens, the page shows the same nodes as a vertical list (stage by stage) with the same states, numbers and buttons, instead of the canvas. *(Claude's call.)*

## Left to the builder

- Exact event field names and JSON shapes, and the node ids.
- Component split and file layout under `src/app/hunt/` and `src/components/`.
- Polling interval tuning, event pruning age, indexes.
- RLS policies, following the existing tables.
- Tests: at least the reporter wiring (counts in events equal `ScrapeStats`), Stop, and the terminal-run path.
- How to keep `pnpm hunt`'s terminal output unchanged while it also writes events.
