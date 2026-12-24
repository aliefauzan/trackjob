#!/usr/bin/env bash
# TrackJob: from nothing to a running app, in one command (macOS).
#
#   ./setup.sh                    inside a clone of the repo
#   ./setup.sh ~/Downloads/cv.pdf also import your CV and pick search keywords from it
#   ./setup.sh "https://docs.google.com/document/d/…/edit?tab=t.…"   the CV can also be a Word
#                                 .docx, a .txt file, or a Google Doc shared as "Anyone with the link"
#
#   Without a clone:
#   curl -fsSL https://raw.githubusercontent.com/aliefauzan/trackjob/main/setup.sh | bash -s -- ~/Downloads/cv.pdf
#
# What it does, in order. Every step checks first, so it is safe to run again:
#   1. Installs what is missing with Homebrew: git, Node 22, Supabase CLI, a container
#      runtime (Colima, unless Docker Desktop or OrbStack is installed), Google Chrome.
#   2. Clones the repo to ~/trackjob (skipped inside a clone) and installs dependencies.
#   3. Creates the local Supabase stack in ~/trackjob-local and starts it.
#   4. Creates your local account and writes .env.local (never overwrites an existing one).
#   5. Asks which AI assistant you use (Claude Code, Codex or Antigravity), installs it if
#      missing and asks you to log in (your browser opens).
#   6. Imports your CV, picks search keywords, switches on the free job sources.
#   7. Starts the app and opens it in your browser.
#
# You are asked for: your Mac password (only if Homebrew has to install something),
# your AI assistant and its login, and your CV (a file or a Google Docs link). Nothing else.
#
# Environment (optional): TRACKJOB_DIR, TRACKJOB_LOCAL_DIR, TRACKJOB_REPO, TRACKJOB_BRANCH,
# TRACKJOB_NO_LAUNCH=1 (set up only, do not start the app),
# TRACKJOB_ASSISTANT=claude|codex|antigravity (skip the question about the assistant).
set -euo pipefail

REPO="${TRACKJOB_REPO:-https://github.com/aliefauzan/trackjob.git}"
BRANCH="${TRACKJOB_BRANCH:-}"
APP_DIR="${TRACKJOB_DIR:-$HOME/trackjob}"
LOCAL_DIR="${TRACKJOB_LOCAL_DIR:-$HOME/trackjob-local}"
CV_PATH="${1:-}"
# The script changes folder later: keep a relative path to the CV working.
if [ -n "$CV_PATH" ] && [ -f "$CV_PATH" ]; then CV_PATH="$(cd "$(dirname "$CV_PATH")" && pwd)/$(basename "$CV_PATH")"; fi
LOGIN_EMAIL="me@trackjob.localhost"

step() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
info() { printf '   %s\n' "$*"; }
die() { printf '\n\033[31mSetup stopped: %s\033[0m\n' "$*" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }
# Read an answer from the keyboard even when the script itself comes from a pipe (curl | bash).
tty_ok() { { : >/dev/tty; } 2>/dev/null; }
ask() { local reply=""; if tty_ok; then printf '%s ' "$1" >/dev/tty; IFS= read -r reply </dev/tty || true; fi; printf '%s' "$reply"; }

[ "$(uname -s)" = "Darwin" ] || die "this script supports macOS only. On Linux or Windows (WSL) follow docs/SETUP-LOCAL.id.md by hand."

# --- 1. Tools ----------------------------------------------------------------
step "1/7 Tools"
if ! have brew; then
  info "Homebrew is missing. Installing it (asks for your Mac password)…"
  tty_ok || die "Homebrew is not installed and there is no terminal to ask for your password. Install it from https://brew.sh, then run this again."
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" </dev/tty
  [ -x /opt/homebrew/bin/brew ] && eval "$(/opt/homebrew/bin/brew shellenv)"
  [ -x /usr/local/bin/brew ] && eval "$(/usr/local/bin/brew shellenv)"
  have brew || die "Homebrew did not install. See https://brew.sh"
fi
have git || { info "Installing git…"; brew install git; }
node_major() { node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
if [ "$(node_major)" -lt 22 ]; then
  info "Installing Node 22…"
  brew install node@22
  NODE_PREFIX="$(brew --prefix node@22)"
  export PATH="$NODE_PREFIX/bin:$PATH"
  [ "$(node_major)" -ge 22 ] || die "Node 22 is installed but not on your PATH. Run: brew link --overwrite node@22"
fi
have supabase || { info "Installing the Supabase CLI…"; brew install supabase/tap/supabase; }
[ -d "/Applications/Google Chrome.app" ] || { info "Installing Google Chrome (used to read Glints and JobStreet)…"; brew install --cask google-chrome || info "Chrome did not install. Glints and JobStreet searches will be skipped until it is installed."; }

docker_up() { docker info >/dev/null 2>&1; }
if ! docker_up; then
  if [ -d /Applications/OrbStack.app ]; then info "Opening OrbStack…"; open -a OrbStack
  elif [ -d /Applications/Docker.app ]; then info "Opening Docker Desktop…"; open -a Docker
  else
    info "No container runtime found. Installing Colima (no window, no licence prompt)…"
    brew install colima docker
    colima start --cpu 2 --memory 4
  fi
  info "Waiting for the container runtime…"
  for _ in $(seq 1 60); do docker_up && break; sleep 3; done
  docker_up || die "the container runtime did not start. Open Docker Desktop (or run 'colima start'), finish its first-run screen, then run this again."
fi
# Colima keeps its socket outside the default path; the Supabase CLI needs to be told.
if have colima && colima status >/dev/null 2>&1 && [ -S "$HOME/.colima/default/docker.sock" ] && [ ! -S /var/run/docker.sock ]; then
  export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"
fi
info "Tools ready: node $(node -v), supabase $(supabase --version 2>/dev/null | head -1)"

# --- 2. Code -----------------------------------------------------------------
step "2/7 Code"
if [ -f package.json ] && grep -q '"name": "trackjob"' package.json; then
  APP_DIR="$(pwd)"
  info "Using this clone: $APP_DIR"
elif [ -f "$APP_DIR/package.json" ]; then
  info "Using the existing clone: $APP_DIR"
else
  info "Cloning into $APP_DIR…"
  if [ -n "$BRANCH" ]; then git clone -b "$BRANCH" "$REPO" "$APP_DIR"; else git clone "$REPO" "$APP_DIR"; fi
fi
cd "$APP_DIR"
corepack enable >/dev/null 2>&1 || info "corepack could not enable pnpm by itself. If the next step fails, run: npm install -g pnpm"
have pnpm || npm install -g pnpm
info "Installing dependencies…"
pnpm install --silent
# Glints and JobStreet use the installed Chrome. The bundled Chromium is the fallback when Chrome is absent.
[ -d "/Applications/Google Chrome.app" ] || pnpm exec playwright install chromium

# --- 3. Database --------------------------------------------------------------
step "3/7 Local database (Supabase)"
mkdir -p "$LOCAL_DIR"
if [ ! -f "$LOCAL_DIR/supabase/config.toml" ]; then
  info "Creating $LOCAL_DIR…"
  (cd "$LOCAL_DIR" && supabase init >/dev/null)
  # Own project name and ports (556xx), so it never collides with another Supabase project on this Mac.
  sed -i '' -E 's/^project_id = .*/project_id = "trackjob_local"/; s/(port = )543([0-9]{2})/\1556\2/' "$LOCAL_DIR/supabase/config.toml"
  sed -i '' '/^\[analytics\]/,/^\[/ s/^enabled = true/enabled = false/' "$LOCAL_DIR/supabase/config.toml"
fi
if [ ! -L "$LOCAL_DIR/supabase/migrations" ] || [ "$(readlink "$LOCAL_DIR/supabase/migrations")" != "$APP_DIR/supabase/migrations" ]; then
  rm -rf "$LOCAL_DIR/supabase/migrations"
  ln -s "$APP_DIR/supabase/migrations" "$LOCAL_DIR/supabase/migrations"
fi
info "Starting Supabase (the first start downloads images: 5 to 15 minutes)…"
(cd "$LOCAL_DIR" && supabase start >/dev/null) || die "Supabase did not start. Run 'cd $LOCAL_DIR && supabase start' to see the error."
# A new database gets every migration on its first start. One from an earlier version gets the missing ones here; the data stays.
(cd "$LOCAL_DIR" && supabase migration up --local >/dev/null 2>&1) || die "could not update the database. Run 'cd $LOCAL_DIR && supabase migration up --local' to see the error."
STATUS_JSON="$(cd "$LOCAL_DIR" && supabase status -o json 2>/dev/null)"
field() { printf '%s' "$STATUS_JSON" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s.slice(s.indexOf("{")));process.stdout.write(String(j[process.argv[1]]??""))})' "$1"; }
API_URL="$(field API_URL)"; DB_URL="$(field DB_URL)"; PUBLISHABLE_KEY="$(field PUBLISHABLE_KEY)"; SERVICE_KEY="$(field SERVICE_ROLE_KEY)"
[ -n "$PUBLISHABLE_KEY" ] || PUBLISHABLE_KEY="$(field ANON_KEY)"
[ -n "$API_URL" ] && [ -n "$DB_URL" ] && [ -n "$PUBLISHABLE_KEY" ] && [ -n "$SERVICE_KEY" ] || die "could not read the Supabase status. Run 'cd $LOCAL_DIR && supabase status'."
info "Database is up: $API_URL"

# --- 4. Account and .env.local ------------------------------------------------
step "4/7 Account and settings"
admin() { curl -fsS -H "apikey: $SERVICE_KEY" -H "Authorization: Bearer $SERVICE_KEY" -H "Content-Type: application/json" "$@"; }
user_id() { admin "$API_URL/auth/v1/admin/users?per_page=200" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const u=(JSON.parse(s).users||[]).find(x=>x.email===process.argv[1]);process.stdout.write(u?u.id:"")})' "$LOGIN_EMAIL"; }
if [ -f .env.local ]; then
  info ".env.local exists: kept as it is."
  # The database was reset since then: make the account again, with the login that .env.local holds.
  saved() { sed -n "s/^$1=//p" .env.local | tail -1; }
  if [ "$(saved SUPABASE_DATABASE_URL)" = "$DB_URL" ] && [ "$(saved TRACKJOB_DEV_LOGIN_EMAIL)" = "$LOGIN_EMAIL" ] && [ -n "$(saved TRACKJOB_DEV_LOGIN_PASSWORD)" ] && [ -z "$(user_id)" ]; then
    admin -X POST "$API_URL/auth/v1/admin/users" -d "{\"email\":\"$LOGIN_EMAIL\",\"password\":\"$(saved TRACKJOB_DEV_LOGIN_PASSWORD)\",\"email_confirm\":true}" >/dev/null
    USER_ID="$(user_id)"
    [ -n "$USER_ID" ] || die "could not create the local account again."
    sed -i '' "s/^TRACKJOB_OWNER_ID=.*/TRACKJOB_OWNER_ID=$USER_ID/" .env.local
    info "The database was empty: the local account is back."
  fi
  grep -q '^TRACKJOB_LOCAL_DIR=' .env.local || printf '\n# Where the local Supabase stack lives (used by pnpm launch).\nTRACKJOB_LOCAL_DIR=%s\n' "$LOCAL_DIR" >> .env.local
else
  PASSWORD="$(openssl rand -hex 16)"
  USER_ID="$(user_id)"
  if [ -z "$USER_ID" ]; then
    admin -X POST "$API_URL/auth/v1/admin/users" -d "{\"email\":\"$LOGIN_EMAIL\",\"password\":\"$PASSWORD\",\"email_confirm\":true}" >/dev/null
    USER_ID="$(user_id)"
  else
    # The account is left from an earlier run whose .env.local is gone: give it the new password.
    admin -X PUT "$API_URL/auth/v1/admin/users/$USER_ID" -d "{\"password\":\"$PASSWORD\"}" >/dev/null
  fi
  [ -n "$USER_ID" ] || die "could not create the local account."
  umask 077
  cat > .env.local <<EOF
# Written by setup.sh. This file stays on your machine (it is in .gitignore).

# Local Supabase ($LOCAL_DIR)
NEXT_PUBLIC_SUPABASE_URL=$API_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$PUBLISHABLE_KEY
TRACKJOB_APP_URL=http://127.0.0.1:3000
SUPABASE_DATABASE_URL=$DB_URL
SUPABASE_DB_POOL_SIZE=5
TRACKJOB_LOCAL_DIR=$LOCAL_DIR

# Encrypts secrets you save in Settings (for example an AI API key).
TRACKJOB_SECRET_KEY=$(openssl rand -base64 32)

NEXT_PUBLIC_LINKEDIN_LOGIN_ENABLED=false

# Local account: you are signed in automatically on 127.0.0.1.
TRACKJOB_DEV_EMAIL_LOGIN=true
TRACKJOB_DEV_LOGIN_EMAIL=$LOGIN_EMAIL
TRACKJOB_DEV_LOGIN_PASSWORD=$PASSWORD
TRACKJOB_OWNER_ID=$USER_ID
TRACKJOB_LOCAL_AUTO_LOGIN=true
EOF
  info "Account created and .env.local written."
fi
# Passwords, your CVs and the signed-in browser profile: for this Mac account only.
mkdir -p data && chmod 700 data
chmod 600 .env.local

# --- 5. AI assistant ----------------------------------------------------------
step "5/7 AI assistant (rates jobs against your CV and reads your CV)"
# The saved choice is the default, so running this again does not change it. A new account has "claude".
CURRENT="$(pnpm -s tj assistant 2>/dev/null | tail -1 || true)"
case "$CURRENT" in claude|codex|antigravity) ;; *) CURRENT="claude" ;; esac
ASSISTANT="${TRACKJOB_ASSISTANT:-}"
if [ -z "$ASSISTANT" ]; then
  ANSWER="$(ask "Pakai asisten apa? 1) Claude Code 2) Codex 3) Antigravity (Enter = $CURRENT):")"
  case "$ANSWER" in
    1|[Cc]laude*) ASSISTANT="claude" ;;
    2|[Cc]odex*) ASSISTANT="codex" ;;
    3|[Aa]ntigravity*) ASSISTANT="antigravity" ;;
    *) ASSISTANT="$CURRENT" ;;
  esac
fi
# "Logged in" from the CLI can be wrong when the login expired. The app and "pnpm check" test it with a real call.
case "$ASSISTANT" in
  claude)
    AI_NAME="Claude Code"; AI_BIN="claude"; AI_PACKAGE="@anthropic-ai/claude-code"; AI_PLAN="needs a Claude Pro or Max plan"
    ai_status() { claude auth status; }; ai_login() { claude auth login; }; AI_LOGIN="claude auth login" ;;
  codex)
    AI_NAME="Codex"; AI_BIN="codex"; AI_PACKAGE="@openai/codex"; AI_PLAN="needs a ChatGPT plan that includes Codex"
    ai_status() { codex login status; }; ai_login() { codex login; }; AI_LOGIN="codex login" ;;
  antigravity) AI_NAME="Antigravity"; AI_BIN="agy" ;;
  *) die "TRACKJOB_ASSISTANT must be claude, codex or antigravity (it is \"$ASSISTANT\")." ;;
esac
pnpm -s tj assistant "$ASSISTANT" >/dev/null 2>&1 || info "Could not save the choice. Set it in the app: Pengaturan → Asisten AI."
if [ "$ASSISTANT" = "antigravity" ]; then
  have agy || info "Install the Antigravity CLI from https://antigravity.google/docs/cli, then run 'agy' once to sign in."
  info "TrackJob cannot let Antigravity rate jobs or write CVs by itself yet: it can read other files on this Mac."
  info "Jobs will be found but not rated until you add an API key or pick Claude Code or Codex in Pengaturan → Asisten AI."
else
  if ! have "$AI_BIN"; then
    info "Installing $AI_NAME…"
    npm install -g "$AI_PACKAGE" >/dev/null 2>&1 || info "$AI_NAME did not install. Later: npm install -g $AI_PACKAGE"
  fi
  ai_ok() { local out; have "$AI_BIN" && out="$(ai_status 2>&1)" && ! printf '%s' "$out" | grep -qiE 'not logged in|logged out'; }
  if ! ai_ok && have "$AI_BIN" && tty_ok; then
    info "Log in to $AI_NAME in the browser window that opens ($AI_PLAN)."
    ai_login </dev/tty || true
  fi
  # Claude Code before 2.1.329 signs itself out again and again on some Macs.
  if [ "$ASSISTANT" = "claude" ] && have claude && [ "$(printf '%s\n' 2.1.329 "$(claude --version 2>/dev/null | grep -oE '[0-9]+\.[0-9]+\.[0-9]+' | head -1)" | sort -V | head -1)" != "2.1.329" ]; then
    info "Your Claude Code is old and can lose its login. Update it: claude update   (with Homebrew: brew upgrade --cask claude-code)"
  fi
  if ai_ok; then info "$AI_NAME is logged in."
  else info "$AI_NAME is not logged in. Jobs will be found but not rated. Later: $AI_LOGIN"; fi
fi

# --- 6. Your data -------------------------------------------------------------
step "6/7 Your CV, keywords and job sources"
if [ -z "$CV_PATH" ]; then
  CV_PATH="$(ask "Your CV: drag a PDF or Word file here, or paste a public Google Docs link. Press Enter to add it later in the app:")"
  CV_PATH="${CV_PATH%\"}"; CV_PATH="${CV_PATH#\"}"; CV_PATH="${CV_PATH%\'}"; CV_PATH="${CV_PATH#\'}"
  # Finder drag-and-drop puts a backslash before spaces, brackets and other signs.
  CV_PATH="${CV_PATH//\\/}"; CV_PATH="${CV_PATH% }"
fi
if [ -n "$CV_PATH" ]; then pnpm -s firstrun --cv "$CV_PATH" || info "First-run setup had a problem. Open the app and finish the checklist on the Hari ini page."
else pnpm -s firstrun || info "First-run setup had a problem. Open the app and finish the checklist on the Hari ini page."; fi

# --- 7. Start -----------------------------------------------------------------
step "7/7 Done"
cat <<EOF
   TrackJob is set up in $APP_DIR

   Every day:        cd $APP_DIR && pnpm launch     start everything and open the app
   Find jobs:        cd $APP_DIR && pnpm hunt       search every source and rate the results
   Something wrong:  cd $APP_DIR && pnpm check      shows what is missing and how to fix it

   The Hari ini page in the app lists what is left to set up.
EOF
if [ "${TRACKJOB_NO_LAUNCH:-}" = "1" ]; then exit 0; fi
info "Starting the app…"
exec pnpm -s launch
