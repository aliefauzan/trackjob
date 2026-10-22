#!/usr/bin/env bash
# Run TrackJob as macOS launchd background services (web, worker, tunnel, awake),
# independent of any terminal. Each one restarts automatically if it crashes,
# after sleep/wake, and on login.
#
# Usage: pnpm service <install|uninstall|restart|status|logs>
set -euo pipefail

DIR="$(cd "$(dirname "$0")/.." && pwd)"
AGENTS="$HOME/Library/LaunchAgents"
LOGS="$HOME/Library/Logs/TrackJob"
DOMAIN="gui/$(id -u)"
PORT="${TRACKJOB_PORT:-3210}"
SERVICES=(web worker tunnel awake)

label() { echo "com.trackjob.$1"; }
plist() { echo "$AGENTS/$(label "$1").plist"; }

# launchd starts with a bare PATH; give it the one node/pnpm/claude live in.
path_env() {
  local node_dir
  node_dir="$(dirname "$(command -v node)")"
  echo "$node_dir:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
}

program_args() {
  case "$1" in
    web)    printf '%s\n' "$DIR/node_modules/.bin/next" start -H 127.0.0.1 -p "$PORT" ;;
    worker) printf '%s\n' "$DIR/node_modules/.bin/tsx" src/worker/index.ts ;;
    tunnel) printf '%s\n' "$(command -v cloudflared)" tunnel --config "$HOME/.cloudflared/trackjob.yml" run trackjob ;;
    awake)  printf '%s\n' /usr/bin/caffeinate -i ;;
  esac
}

write_plist() {
  local name="$1" args=""
  while IFS= read -r a; do args+="    <string>$a</string>"$'\n'; done < <(program_args "$name")
  cat > "$(plist "$name")" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$(label "$name")</string>
  <key>ProgramArguments</key>
  <array>
$args  </array>
  <key>WorkingDirectory</key>
  <string>$DIR</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>$(path_env)</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>StandardOutPath</key>
  <string>$LOGS/$name.log</string>
  <key>StandardErrorPath</key>
  <string>$LOGS/$name.log</string>
</dict>
</plist>
PLIST
}

unload() {
  for s in "${SERVICES[@]}"; do
    launchctl bootout "$DOMAIN/$(label "$s")" 2>/dev/null || true
  done
}

case "${1:-}" in
  install)
    command -v cloudflared >/dev/null || { echo "cloudflared not installed: brew install cloudflared" >&2; exit 1; }
    [[ -f "$HOME/.cloudflared/trackjob.yml" ]] || { echo "No tunnel config. Run: pnpm tunnel:setup <hostname>" >&2; exit 1; }
    mkdir -p "$AGENTS" "$LOGS"
    echo "→ Building"
    (cd "$DIR" && pnpm build)
    unload
    for s in "${SERVICES[@]}"; do
      write_plist "$s"
      launchctl bootstrap "$DOMAIN" "$(plist "$s")"
    done
    echo "✓ Installed. Logs: $LOGS  ·  Status: pnpm service status"
    ;;
  uninstall)
    unload
    for s in "${SERVICES[@]}"; do rm -f "$(plist "$s")"; done
    echo "✓ Removed TrackJob services"
    ;;
  restart)
    # Rebuild so code changes go live, then restart web + worker.
    (cd "$DIR" && pnpm build)
    launchctl kickstart -k "$DOMAIN/$(label web)"
    launchctl kickstart -k "$DOMAIN/$(label worker)"
    echo "✓ Rebuilt and restarted web + worker"
    ;;
  status)
    for s in "${SERVICES[@]}"; do
      if info="$(launchctl print "$DOMAIN/$(label "$s")" 2>/dev/null)"; then
        state="$(awk -F' = ' '/^\tstate/ {print $2; exit}' <<<"$info")"
        pid="$(awk -F' = ' '/^\tpid/ {print $2; exit}' <<<"$info")"
        printf '%-7s %s%s\n' "$s" "$state" "${pid:+ (pid $pid)}"
      else
        printf '%-7s not installed\n' "$s"
      fi
    done
    ;;
  logs)
    tail -n 50 -f "$LOGS"/*.log
    ;;
  *)
    echo "Usage: pnpm service <install|uninstall|restart|status|logs>" >&2
    exit 1
    ;;
esac
