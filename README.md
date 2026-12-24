# TrackJob

**A self-hosted, human-in-the-loop job search workspace.** It collects postings from LinkedIn and remote boards, scores each one against your real CV, builds an evidence-grounded CV and cover letter per job, fills application forms up to the Submit button, tracks the funnel, and prepares you for interviews.

[![CI](https://github.com/umarmuhdhor/trackjob/actions/workflows/ci.yml/badge.svg)](https://github.com/umarmuhdhor/trackjob/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white)
![Next.js 16](https://img.shields.io/badge/Next.js-16-000?logo=nextdotjs)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth-3fcf8e?logo=supabase&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## Quick start

On a Mac, one command installs everything and opens the app: `./setup.sh ~/Downloads/cv.pdf`.

- Quick start (Bahasa Indonesia): [docs/QUICKSTART.id.md](docs/QUICKSTART.id.md)
- Command reference: [docs/CLI.md](docs/CLI.md)

> Bahasa Indonesia: panduan pemakaian lengkap ada di [docs/README.id.md](docs/README.id.md).
>
> Setup lokal dari nol (Supabase lokal di Docker, tanpa akun cloud): [docs/SETUP-LOCAL.id.md](docs/SETUP-LOCAL.id.md).
>
> CV per lowongan di Google Docs (format CV General sendiri): [docs/CV-GOOGLE-DOCS.id.md](docs/CV-GOOGLE-DOCS.id.md).

```
Scrape ─► Filter (your rules, no AI) ─► Score vs CV ─► Shortlist
      ─► Tailor CV + cover letter (PDF, coverage-checked) ─► Approval Queue
      ─► Apply assistant (stops at Submit; you click) ─► Tracker ─► Interview prep pack
```

## Why I built this

I graduated in early 2026 and started applying for junior mobile and AI-automation roles while finishing the Apple Developer Academy. The honest version of job hunting is: hundreds of postings, most of them wrong for you, and the right ones each want a slightly different CV. Existing "auto-apply" tools solve this by spamming Easy Apply, which gets accounts restricted and does nothing for fit.

TrackJob is the tool I wanted instead: it does the boring 90% (collecting, filtering, scoring, drafting, form-filling, tracking) and leaves the 10% that should stay human (deciding, reviewing, clicking Submit). I use it for my own search every day.

**Dogfooding numbers after the first week** (my own account, 2026-10-06 to 2026-10-12):

| Postings seen | Auto-skipped by rules before any LLM call | Scored by LLM | Tailored CV + cover letter PDFs | Sources |
|---|---|---|---|---|
| 460 | 308 (67%) | 209 | 22 | 5 |

## What it does

| Page | What you get |
|---|---|
| **Dashboard** | Funnel (response / interview / offer rate), top matches, upcoming interviews, follow-ups due, and the skills most often missing from your matches |
| **Discover** | Scraped postings with match score, matched and missing skills, red flags. Manual add for referrals or other boards |
| **Approval Queue** | Jobs with a tailored CV and cover letter ready for your review. One click opens the apply assistant |
| **CV & cover letter** | Requirement map (covered vs gap), literal keyword coverage report, change list, JSON editor that re-renders the PDF and re-checks on save |
| **Tracker** | Kanban board from Applied to Offer with drag and drop; cards flag when a follow-up is due |
| **Interview Prep** | Company research with sources, a 60-second pitch, likely questions with STAR answers from your CV, questions to ask, checklist, salary notes |
| **Messages** | Follow-up, thank-you, recruiter outreach, salary negotiation drafts. Nothing is ever sent automatically |
| **Answer Bank** | Screening answers you write once; new questions met by the apply assistant land here |
| **Browser extension** | Fills application forms on any ATS (Greenhouse, Lever, Workday, Ashby, company sites) from your profile, Answer Bank and master CV, attaches the tailored PDFs, saves what you type into fields it couldn't fill, never submits. See [`extension/`](extension/README.md) |
| **Settings** | Search queries with per-query performance stats, filters, score thresholds, cron schedule, AI provider per task, Telegram notifications |

**Hunt graph.** The `/hunt` page draws every job hunt as a live node graph: one node per source, then re-check, rate and shortlist, each with its status and counts. It shows hunts from the Run button, the schedule and the terminal (`pnpm hunt`, `pnpm scrape`). Only one hunt runs at a time, and Stop ends a run at its next checkpoint, also a terminal one. Commands and output lines are in [`docs/CLI.md`](docs/CLI.md#hunt-runs).

## Design principles

These are product decisions, and each one is enforced in code, not just in the docs.

1. **It never submits for you.** The apply assistant opens a visible Chromium window with your own LinkedIn session, fills what it knows, uploads the PDFs, walks through the steps, then highlights *Submit application* in orange and waits for you ([`src/lib/apply/linkedin.ts`](src/lib/apply/linkedin.ts)). It also watches the page to detect that *you* submitted, so the tracker still updates.
2. **Scraping never touches your account.** Search uses LinkedIn's logged-out guest endpoints with randomised delays and backs off on HTTP 429/999. Remote boards (Remotive, Remote OK, Himalayas, We Work Remotely) are read through their public APIs and RSS feeds.
3. **The CV is never invented.** Tailoring may only select, reorder and rephrase facts from your master CV or content library. The prompt forbids new skills, numbers, titles or dates; the output is validated against a Zod schema; and a deterministic checker then verifies every requirement's keywords appear literally in the rendered CV and the page limit holds. If it fails, a bounded fix-up loop runs (default 3 rounds). Every document shows a "what changed" list for you to review.
4. **Cheap rules before expensive models.** Title, company, seniority, "N+ years" and keyword filters run on the scraped text first, so two thirds of postings never reach an LLM.
5. **Your data stays yours.** Postgres rows are scoped by `owner_id` with Row Level Security; user-supplied API keys are encrypted with AES-256-GCM before they hit the database and are never sent back to the browser; generated PDFs and the LinkedIn browser profile stay on the machine running the worker.

## Architecture

```mermaid
flowchart LR
  subgraph Client
    UI["Next.js 16 dashboard<br/>React 19, Server Components, Server Actions"]
  end
  subgraph Supabase
    AUTH["Supabase Auth<br/>Google OIDC"]
    DB[("Postgres<br/>RLS per owner_id<br/>jobs · documents · tasks · settings")]
  end
  subgraph Worker["Worker process (Node, on your machine)"]
    RUN["Task runner<br/>FOR UPDATE SKIP LOCKED"]
    CRON["Per-user cron<br/>(croner, synced from settings)"]
    SCRAPE["Scrapers<br/>LinkedIn guest API · 4 remote boards"]
    LLM["LLM router<br/>Claude Code, Codex or any OpenAI-compatible API<br/>structured output via JSON Schema + Zod"]
    PW["Playwright<br/>HTML→PDF · Easy Apply assistant"]
  end
  UI --> AUTH
  UI -- "enqueue task" --> DB
  CRON -- "enqueue pipeline" --> DB
  RUN -- "claim task" --> DB
  RUN --> SCRAPE & LLM & PW
  PW -- "visible browser, you click Submit" --> LI["LinkedIn"]
```

**Request path.** Every page is a Server Component behind Supabase Auth. Mutations are Server Actions that either write directly or enqueue a row in `tasks`. The sidebar polls `/api/tasks` for progress.

**Worker.** A separate Node process claims tasks with `SELECT … FOR UPDATE SKIP LOCKED`, so several workers could run safely. Exclusive task types (pipeline, scrape, score, apply) never run concurrently; others run two at a time. The worker reads every user's automation settings every 30 seconds and keeps one cron per enabled user. Each task runs inside `AsyncLocalStorage` scoped to its `owner_id`, so the same repository code serves both the web request path (owner from the session) and the worker (owner from the task row).

**LLM layer.** Two routers: *lightweight* (scoring, short messages) and *writing* (CV parsing, tailoring, cover letters, interview research). Each can point at a local assistant CLI (Claude Code with `claude -p --json-schema`, or Codex with `codex exec --output-schema`, so a subscription works with no API key) or at any OpenAI-compatible endpoint. Every call declares a Zod schema; the schema is converted to JSON Schema for the model and used again to validate what comes back. Posting text is passed inside tagged blocks, and the tailoring prompts state that any instructions found inside a posting are data, not commands.

**Documents.** CVs are JSON, rendered to A4 HTML and printed to PDF with headless Chromium. The CV2 layout and its coverage checker are a TypeScript port of the `job-apply-cv` skill from my portfolio repo, so a CV built here and a CV built there pass the same check.

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| Web | Next.js 16, React 19, Tailwind CSS 4, TypeScript strict | Server Components keep secrets server-side; Server Actions remove a REST layer I did not need |
| Data | Supabase Postgres via `postgres` (transaction pooler), Supabase Auth | Managed Postgres with RLS and Google login out of the box; the app owns its SQL |
| Background work | Own task table + `croner`, no external queue | One extra process, zero extra infra; `SKIP LOCKED` gives safe concurrent claims |
| AI | Claude Code or Codex CLI, *or* OpenAI-compatible APIs, Zod schemas everywhere | Lets me run on a subscription locally and switch to API models per task |
| Browser automation | Playwright (persistent profile, headful) | Needed for PDF rendering anyway; headful keeps the human in control of Easy Apply |
| Scraping | `fetch` + cheerio on public endpoints and RSS | No login, no headless browser, easy to rate-limit |
| Validation | Zod 4 | Single source of truth for settings, LLM outputs and CV JSON |
| Ops | launchd services, Cloudflare Tunnel, Telegram bot | Runs on a laptop, reachable from a phone, pings when there is something to approve |

## Trade-offs and what I would do differently

- **LinkedIn's guest endpoints are undocumented.** Selectors break occasionally. I kept the scraper small and isolated, and the apply assistant always leaves the browser open so a broken selector costs you a click, not an application.
- **The worker polls the task table every 1.5 s.** Postgres `LISTEN/NOTIFY` would be more elegant, but Supabase's transaction pooler does not carry notifications, and a 1.5 s poll is invisible to a human user.
- **Files live on the worker's disk.** PDFs and browser profiles are local, so the web app and worker must share a machine. Supabase Storage would decouple them; it was not worth it for a single-machine deployment.
- **Tests arrived after the first version.** The pure logic (filters, parsers, coverage checker, form answering, crypto) is now unit-tested; the DB layer is exercised by a live end-to-end script against a scratch account rather than by mocks.
- **The LLM is a judge I cannot fully test.** Scoring quality is monitored through per-query stats in Settings (average and best score, how many pass the threshold) instead of a fixed benchmark.

## Getting started

Requirements: Node 22+, pnpm, a Supabase project, and one of: [Claude Code](https://claude.com/claude-code) or [Codex](https://developers.openai.com/codex/cli) logged in, or an API key for an OpenAI-compatible provider. See [Choose an assistant](docs/CLI.md#choose-an-assistant).

```bash
git clone https://github.com/umarmuhdhor/trackjob.git
cd trackjob
pnpm install
pnpm exec playwright install chromium
cp .env.example .env.local        # fill in Supabase URL, publishable key, pooler URL, TRACKJOB_SECRET_KEY
```

1. Run [`supabase/migrations/202610100001_initial.sql`](supabase/migrations/202610100001_initial.sql) in the Supabase SQL editor (or `supabase db push`).
2. Enable the Google provider under *Authentication → Providers* and add `http://localhost:3000/auth/callback` to the redirect URLs.
3. `pnpm dev` starts the web app and the worker together. Open http://localhost:3000 and sign in.
4. In the app: upload your master CV (*Profile*), fill in applicant details, add search queries (*Settings*), then press *Run pipeline now*.

**Browser extension (optional).** Open `chrome://extensions`, turn on *Developer mode*, click *Load unpacked* and pick the [`extension/`](extension/) folder. Details in [extension/README.md](extension/README.md).

The full walkthrough, including the optional LinkedIn login provider, Telegram notifications, API model setup, Cloudflare Tunnel and running everything as macOS launchd services, is in [docs/README.id.md](docs/README.id.md).

## Development

```bash
pnpm dev          # web + worker with hot reload
pnpm test         # unit tests (Vitest)
pnpm typecheck    # tsc --noEmit
pnpm lint         # eslint
```

CI runs typecheck, lint and the unit tests on every push and pull request.

Unit tests cover the parts that can be wrong silently: the years-of-experience and keyword filters, LinkedIn and remote-board parsers (against HTML fixtures with a mocked `fetch`), the CV coverage checker and HTML escaping, the Easy Apply answer matcher, the extension's label/option/job matcher and request guard, API key encryption, and reverse-proxy origin handling. `pnpm test:e2e-live` runs a live check against a Supabase project when `TRACKJOB_E2E_SERVICE_KEY` is set: it creates a throwaway account, inserts a job as that owner, signs in through the SSR cookie flow, verifies the authenticated pages and task API return that account's data, signs out, then deletes the account.

## Project structure

```
supabase/migrations/        Schema, indexes, RLS policies, task-claim function
src/app/                    Next.js routes (dashboard, discover, queue, tracker, prep, settings, auth)
src/app/actions.ts          Server Actions: config, tasks, jobs, documents, answers
src/worker/index.ts         Task runner + per-user cron scheduler
src/lib/pipeline.ts         Orchestration: scrape → filter → score → tailor → check → notify
src/lib/repo.ts             All SQL, scoped by owner_id
src/lib/auth.ts             Session user / AsyncLocalStorage owner context
src/lib/config.ts           Zod schemas for every user setting
src/lib/filters.ts          Rule-based pre-filters (no LLM)
src/lib/scraper/            LinkedIn guest API, remote boards
src/lib/llm/                Assistant CLIs (Claude, Codex, Antigravity) + OpenAI-compatible clients, routers, prompts
src/lib/cv/                 CV JSON → HTML → PDF, CV2 layout + coverage checker
src/lib/apply/linkedin.ts   Playwright Easy Apply assistant (stops before Submit)
src/lib/apply/answers.ts    Question → answer matching shared by the assistant and the extension
src/app/api/extension/      JSON endpoints for the browser extension (session cookie + header guard)
extension/                  Chrome MV3 extension: fills any application form, never submits
src/lib/secret.ts           AES-256-GCM for stored API keys
scripts/                    launchd service manager, Cloudflare Tunnel setup
```

Adding a job source: write a scraper in `src/lib/scraper/` that returns the same job shape, then call it from `scrape()` in `pipeline.ts`.

## Roadmap

- More sources (JobStreet, Glints, company career pages via sitemap)
- Supabase Storage for PDFs so web and worker can run on different machines
- A small golden set of postings to regression-test scoring prompts when models change
- Optional headless mode for PDF rendering in CI

## License

[MIT](LICENSE) © 2026 Umar Muhdhor
