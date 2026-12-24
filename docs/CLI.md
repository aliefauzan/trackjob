# TrackJob command reference

Run every command from the repo folder (`cd ~/trackjob`).
TrackJob never submits an application and never types a password. You do both.

| Command | Purpose |
|---|---|
| `pnpm launch` | Start everything for the day and open the app |
| `pnpm check` | Health check with a fix for each failed line |
| `pnpm firstrun` | Fill a new account: free job sources, CV import, search keywords |
| `pnpm signin` | Sign in to Threads or LinkedIn in the scraper browser |
| `pnpm tj` | Look up and update jobs from the terminal |

## Choose an assistant

One assistant does all the AI work: ratings, CVs, letters and interview research. It uses your own subscription.
Choose it in Pengaturan → Asisten AI, or with `pnpm tj assistant <claude|codex|antigravity>`.

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Install | `npm install -g @anthropic-ai/claude-code` | `npm install -g @openai/codex` | https://antigravity.google/docs/cli |
| Log in | `claude auth login` | `codex login` | `agy` |
| Call without a screen | `claude -p` | `codex exec` | `agy -p` |
| Used by TrackJob for ratings and CVs | Yes | Yes | Not yet |
| File access when TrackJob calls it | Ratings: none. CV from a portfolio: only that folder (`--restricted`) | None. Portfolio files are added to the prompt | Cannot be limited yet |
| Your own Chrome, in an assistant session | Claude extension | Codex extension | `/browser` in the IDE or CLI |
| Skills in `.agents/skills/` | Yes | Yes | Yes |

A job ad comes from the internet and can hold instructions for the AI. TrackJob therefore does not call Antigravity by itself until its file access can be limited.
Use an API key for the ratings, or pick Claude Code or Codex.
`TRACKJOB_ALLOW_ANTIGRAVITY=1` removes this block. It exists only to test the file access.

## `pnpm launch`

Steps, in order:

1. Starts the container runtime (Docker Desktop, OrbStack or Colima) if it is off.
2. Starts the local Supabase database if it does not answer.
3. Starts the web app and the worker (`pnpm dev`), unless they already run.
4. Opens the app in your browser.

| Option | Effect |
|---|---|
| `--no-open` | Do not open the browser |

Example: `pnpm launch --no-open`

Stop it with Ctrl+C. The database keeps running in the background.
The command needs `.env.local`. Run `./setup.sh` first if the file is missing.

## `pnpm check`

The command has no options. It changes nothing, except the stored connection state of the assistant.
To check the assistant, it makes one small AI call.
It prints one line per item: `✔` is good, `!` is optional, `✖` is required and missing.
Each line that is not `✔` shows a fix after `→`.
The exit code is 1 when a required item is missing.

Items checked:

- Node.js 22 or newer, Docker CLI, container runtime, Supabase CLI.
- `.env.local` and its required settings.
- The Supabase folder, the database, the database tables, the local account.
- The setup checklist from the Today page.
- The selected AI assistant (does it answer?) and Google Chrome.
- The scraper logins and the running app.

Example: `pnpm check`

## `pnpm firstrun`

`setup.sh` runs this command once. You can run it again: it fills only what is empty.

| Option | Effect |
|---|---|
| (none) | Switch on the free job sources and add the starter company career boards |
| `--cv <file.pdf>` | Also import the CV, fill empty applicant details from it, and pick search keywords |
| `--location <place>` | Location for the suggested search keywords (default `Indonesia`) |

Example: `pnpm firstrun --cv ~/Downloads/cv.pdf --location Singapore`

`--cv` takes a PDF, a Word `.docx`, a `.txt` file, or a Google Docs link.
The Doc must be shared as "Anyone with the link".
For a Doc with several tabs, use the link of the CV tab (it contains `?tab=…`).

The CV import and the keywords use the selected AI assistant. Log in to it first (see [Choose an assistant](#choose-an-assistant)).
A saved master CV is kept as it is. Your own search keywords are kept as they are.

## `pnpm signin`

The scraper uses this login only when a site blocks or rate limits the search without a login.
It reads a few search pages per run. It never posts, messages or applies.

| Command | Effect |
|---|---|
| `pnpm signin threads` | Open the Threads login page and wait up to 10 minutes for you to sign in |
| `pnpm signin linkedin` | The same for LinkedIn |
| `pnpm signin status` | Print which sites are signed in. No window opens |

Example: `pnpm signin linkedin`

You type the password yourself in the window. TrackJob does not read or store the password.
The browser keeps the session cookie in `data/browser-profile`.

Risk: a search with your LinkedIn login can cause LinkedIn to restrict your account.
Switch the LinkedIn login off with `pnpm tj sources session-linkedin=off`.

### Output lines for scripts and agents

| Line | Printed by | Meaning | What to do |
|---|---|---|---|
| `LOGIN_NEEDED <site>: …` | a scrape (`pnpm hunt`, `pnpm scrape`) | The search needs a login and the scraper browser is not signed in to `<site>` | Run `pnpm signin <site>` and sign in yourself |
| `LOGIN_OK <site>: session saved.` | `pnpm signin <site>` | The sign-in finished and the session is saved | Run the search again |

`<site>` is `threads` or `linkedin`.
If you are already signed in, `pnpm signin <site>` prints `LOGIN_OK <site>: already signed in to <label>.` and opens no window.

## Hunt runs

`pnpm hunt` and `pnpm scrape` show live on the Hunt page (`/hunt`), the same as the Run button and the scheduled hunt.
A plain `pnpm scrape` starts its own run. `pnpm hunt` runs its steps in the same process and does not set `HUNT_RUN_ID`. A standalone `pnpm scrape`, `refilter` or enrich script reads `HUNT_RUN_ID` if it is set.

One hunt runs at a time, whoever starts it (button, schedule or terminal).
If another hunt is running, the command prints this line, starts nothing and exits with code 1:

```
Another hunt is running (run #<id>, started <hh:mm> from the <origin>). Not starting.
```

`<origin>` is `button`, `schedule` or `terminal`.
A run with no event for 10 minutes counts as dead and no longer holds the lock.

Stop on the Hunt page also stops a terminal run. The run ends at its next checkpoint, so no job is half saved. The terminal prints:

```
STOPPED <runId> by user from the Hunt page
```

A run with no event for 10 minutes can be taken over by a new hunt. If the old run is still going, it stops at its next checkpoint and prints:

```
STOPPED <runId>: another run took over (no signal for 10 minutes)
```

Ctrl+C in a terminal run (`hunt`, `scrape`, `refilter` and the enrich scripts) asks for the same stop. Press it again, close the terminal window, or send SIGTERM, to quit at once: the run is closed as `stopped` first (2 seconds at most).

A wrong flag is an error, and nothing runs. Flags of `pnpm scrape` go after `--`: `pnpm hunt -- --only threads`.

`pnpm refilter` opens every posting that waits for you, about 5 seconds each. With hundreds of jobs it takes an hour or more. It saves each closed posting at once, so you can stop it at any time. `--dry` changes nothing, `--since-hours 24` checks only new jobs.

One worker runs per database. A second `pnpm worker` waits, and takes over when the first one stops.

| Variable | Effect |
|---|---|
| `HUNT_RUN_ID` | Read by `scrape`, `refilter` and the enrich scripts. They report into that run and do not take the lock. Set it by hand only to attach one of them to an existing run |

### `Done:` line of `pnpm scrape`

`pnpm scrape` ends with `Done: {…}` and the totals of the run:

| Key | Counts |
|---|---|
| `seen` | Remote boards and the extra sources: jobs that passed the keyword, posted-window and age pre-filters. LinkedIn (guest and your login): every card read, so `dropped` stays 0 there |
| `inserted` | New jobs saved |
| `filtered` | New jobs saved as filtered out, with the reason in `reasons` |
| `duplicates` | Jobs whose company and title are already in TrackJob |
| `errors` | Failed pages or sources |
| `known` | Jobs already in TrackJob by source and external id |
| `dropped` | Jobs removed before `seen` by the keyword, posted-window or age pre-filters |
| `reasons` | Why jobs were filtered or dropped: reason text and count |

A `stopped` run prints the `STOPPED` line, then the `Done:` line with what was saved before the stop.

## `pnpm tj`

Usage: `pnpm tj <command> …`. Add `-s` (`pnpm -s tj …`) to hide the pnpm header.
`--json` gives machine-readable output on `find`, `show`, `add`, `due`, `top`, `stats`, `answers list`, `applicant`, `apply`, `tailor`, `mail` and `docs`.
Every option except `--json`, `--apply` and `--needs-reply` needs a value.
An option that a command does not know is an error, and nothing is saved.

### find

`pnpm tj find <text>` lists jobs whose company, title or URL contains the text, word for word. Search for the company alone to see whether you applied. The limit is 40 rows.

Example: `pnpm tj find "backend engineer"`

### show

`pnpm tj show <id>` prints one job: stage, dates, CV sent, notes, contact and the last 8 timeline events. `--json` also has the text of the job ad.

Example: `pnpm tj show 412`

### stage

`pnpm tj stage <id…> <stage>` moves one or more jobs to a stage.

Stages: `new`, `shortlisted`, `ready`, `applied`, `screening`, `assessment`, `interview_hr`, `interview_user`, `interview_final`, `offer`, `accepted`, `rejected`, `withdrawn`, `skipped`.

| Option | Effect |
|---|---|
| `--note "text"` | Message on the timeline |
| `--date 2026-12-14` | When you applied |
| `--cv <url or tab id>` | The CV that was sent. A Google Docs tab id needs a saved CV Google Doc (`pnpm tj docs link <link>`) |
| `--cv-label "name"` | Label for that CV (default: the old label, or `CV`). Without `--cv` only the label changes |
| `--salary "text"` | The salary you asked for. It is added to the notes |
| `--contact "Name <mail>"` | Recruiter or HR contact |
| `--next <n>` | Follow up in n working days. `0` sets no follow-up |
| `--interview "2026-12-18 14:45"` | Interview time, local time. The output repeats it, and says when it is in the past or has no hour |

A move to `applied` sets a follow-up (7 working days, or the number in Pengaturan → Otomatis) when the job has no follow-up date.
A move to `rejected`, `withdrawn`, `skipped` or `accepted` clears the follow-up date.
A move out of `ready` closes the open run of the assistant (see `apply`): `sent` when the application went out, `stopped` when it was called off.

Example: `pnpm tj stage 412 415 applied --cv t.abc123 --cv-label "CV - Backend" --salary "Rp 12 juta"`

### set

`pnpm tj set <id> field=value…` changes fields of one job. An empty value clears the field.

Fields: `notes`, `next_action_note`, `next_action_at`, `contact_name`, `contact_email`, `cv_doc_url`, `cv_doc_label`, `interview_at`, `applied_at`, `salary_offer`, `starred`, `waiting_on` (`me` or `them`), `todo` (at most 60 characters).
Date fields accept only `2026-12-14` or `"2026-12-18 14:45"`. `starred` accepts `yes`/`no`, `on`/`off`, `true`/`false` or `1`/`0`.

Example: `pnpm tj set 412 contact_name="Recruiter Name" next_action_note="Follow up by email"`

### add

`pnpm tj add --url <u> --title <t> --company <c>` adds a job by hand. It checks for a duplicate first.

| Option | Effect |
|---|---|
| `--url`, `--title`, `--company` | Required |
| `--location <l>` | Job location |
| `--salary <s>` | Salary text from the posting |
| `--stage <s>` | Start stage (default `new`). `applied` also sets the follow-up date |
| `--note <n>` | Where the job came from |
| `--desc-file <f>` | Text file with the job description |
| `--posted <date>` | Posting date |

Your filters do not skip a job that you add by hand, also not in `pnpm refilter`. The command prints a note if they would.

Example: `pnpm tj add --url https://example.com/jobs/1 --title "Backend Engineer" --company "Example" --location Jakarta --note "from a recruiter"`

### due

`pnpm tj due` prints the same work as the page Hari ini: upcoming interviews, follow-ups that are due, applications where the assistant needs you, and applications that are not sent yet. The last line counts applications without a reply that have nobody to write to.

Example: `pnpm tj due --json`

### top

`pnpm tj top [n]` prints the best matches that you have not applied to, in the order of the page Cari loker. The default is 15 rows.
A score with `±` is a guess from keywords: the AI has not rated that job yet. With `--json` it is `estimate`.

| Option | Effect |
|---|---|
| `--stage <a,b>` | Every job in these stages, by AI score, instead of the best matches |

Example: `pnpm tj top 10 --stage new,shortlisted`

### stats

`pnpm tj stats` prints counts per stage, the funnel, the backlog and gaps in the records.

Example: `pnpm tj stats`

### skip-stale

`pnpm tj skip-stale` counts unreviewed jobs older than N days. Starred jobs are kept.

| Option | Effect |
|---|---|
| `--days <n>` | Age limit in days (default 14) |
| `--apply` | Skip the jobs. Without this option the command is a dry run |

Example: `pnpm tj skip-stale --days 21 --apply`

Undo one job with `pnpm tj stage <id> new`.

### answers

| Command | Effect |
|---|---|
| `pnpm tj answers list` | Print the Answer Bank |
| `pnpm tj answers import <file.json>` | Add or update answers from a JSON file |

The file is a list of `{question, answer, tags?}` objects. A question that exists gets the new answer. If one entry has no question or no answer, or a question is in the file twice, nothing is saved.
To keep a copy, save the list of `pnpm -s tj answers list --json`. The same command imports it again.

Example: `pnpm tj answers import ~/answers.json`

### applicant

`pnpm tj applicant` prints Profil dan CV → Data diri. `pnpm tj applicant key=value…` changes them.

Keys: `fullName`, `email`, `phone`, `city`, `linkedinUrl`, `githubUrl`, `portfolioUrl`, `expectedSalary`, `noticePeriod`, `yearsOfExperience`, `willingToRelocate`, `preferredLocations`, `availableFrom`, `englishLevel`.
`preferredLocations` is a comma-separated list. `willingToRelocate` accepts `yes`/`no`, `on`/`off`, `true`/`false` or `1`/`0`.

Example: `pnpm tj applicant city=Jakarta preferredLocations="Bandung,Remote" willingToRelocate=yes`

### assistant

`pnpm tj assistant` prints the selected assistant: `claude`, `codex` or `antigravity`.
`pnpm tj assistant <name>` selects another one. The change applies to the next AI call.

Example: `pnpm tj assistant codex`

### sources

`pnpm tj sources` prints the source switches. `pnpm tj sources name=on|off…` changes them.

Names: `kalibrr`, `jobstreet`, `glints`, `gigs`, `web`, `threads`, `remote`, `ats`, `dealls`, `techinasia`, `karirhub`, `mycareersfuture`, `session-threads`, `session-linkedin`.
`ats` is "Situs karier perusahaan". `session-threads` and `session-linkedin` are the logins under "Akun buat situs yang minta login".

Example: `pnpm tj sources dealls=on session-linkedin=off`

### ats

| Command | Effect |
|---|---|
| `pnpm tj ats list` | Print the company career boards |
| `pnpm tj ats add <greenhouse\|lever\|ashby> <slug> [name]` | Add one company |
| `pnpm tj ats remove <slug>` | Remove one company |

The slug is the board name in the careers URL, for example `jobs.lever.co/<slug>`. The whole URL also works.

Example: `pnpm tj ats add greenhouse examplecorp Example Corp`

### apply

`pnpm tj apply <id>` shows what an assistant did on one application: its step, its status, the answers it filled in, and the PDF files of the job.
With options it reports progress. The `job-apply` skill uses it. The page `/lamaran/kirim` shows the result.

| Option | Effect |
|---|---|
| `--assistant <claude\|codex\|antigravity>` | Who does the work. Required for the first report |
| `--step <read\|cv\|form\|audit\|send>` | The step it is at |
| `--status <working\|needs_you\|ready\|stopped\|failed>` | Default `working`. `ready` means that the form is filled in and the user can submit |
| `--needs "<text>"` | What the user must do, in one sentence. Required with `needs_you`. With `failed` it is the reason |
| `--form-url <url>` | Address of the form, http(s) only. The "Buka di Chrome" button looks for this tab |
| `--answers <file.json>` | What was filled in: `[{"question": "…", "answer": "…"}]` |
| `--blanks <file.json>` | Fields left empty on purpose: `[{"question": "…", "reason": "…"}]` |

- The first report starts a run. It moves a job from `new` or `shortlisted` to `ready`. One job has one open run.
- A report without `--needs` clears the last request.
- A run in `working` without a report for 30 minutes shows as disconnected.
- `sent` is refused. After the user submits, use `pnpm tj stage <id> applied`.
- Answers to a question about a password or a one-time code are refused.
- After the user stops the run or skips the job, the next report is refused.

Example: `pnpm tj apply 412 --assistant codex --step form --form-url https://example.com/apply/412`

### tailor

`pnpm tj tailor <id>` queues the built-in CV and cover letter for one job. TrackJob must be running, because its worker makes them.
`pnpm tj apply <id>` prints the PDF paths when they are ready.

Example: `pnpm tj tailor 412`

### mail

News from the mailbox, for the page `/lamaran/kabar`. TrackJob cannot read mail. An assistant with access to the mailbox reports one line per mail.

| Command | Effect |
|---|---|
| `pnpm tj mail list` | Print the last 50 lines |
| `pnpm tj mail add …` | Add a line. The same `--url` updates the old line |

| Option of `add` | Effect |
|---|---|
| `--company`, `--summary`, `--url`, `--kind` | Required. The summary is one line of at most 200 characters. Never paste the mail |
| `--kind <reply\|draft>` | `reply`: a mail that came in. `draft`: a mail that the user can check and send |
| `--job <id>` | The job it belongs to |
| `--needs-reply` | The sender expects an answer |
| `--date <date>` | Date of the mail (default: now) |

Example: `pnpm tj mail add --company Example --summary "Interview invitation" --url https://mail.example.com/1 --kind reply --job 412 --needs-reply`

### docs

`pnpm tj docs` prints where CVs are kept, the address of the CV Google Doc, and what the assistant last saw in it.
`pnpm tj logos [--limit 40]` finds missing company logos now, only on the page that the job itself comes from. The worker does this by itself, a few companies every 5 minutes. A company whose page shows no logo keeps its initials.
`pnpm tj docs link <link>` saves which Google Doc holds the CVs. Copy the address with the tab of the full CV open.
`pnpm tj docs set <file.json>` saves what the assistant saw. TrackJob cannot open the document, and it warns when the document is almost full (100 tabs).

The file: `{"tabs": 42, "groups": [{"name": "Backend", "cvs": ["CV - Example"]}], "waiting": []}`.
`groups` are the parent tabs. `waiting` lists CVs that did not fit.

Example: `pnpm tj docs set /tmp/docs.json`
