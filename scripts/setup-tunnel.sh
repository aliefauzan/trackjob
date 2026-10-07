#!/usr/bin/env bash
# One-time Cloudflare Tunnel setup for TrackJob.
# Usage: pnpm tunnel:setup jobs.yourdomain.com
set -euo pipefail

HOSTNAME="${1:-}"
TUNNEL="trackjob"
PORT="${TRACKJOB_PORT:-3210}"
CF_DIR="$HOME/.cloudflared"
CONFIG="$CF_DIR/$TUNNEL.yml"

if [[ -z "$HOSTNAME" ]]; then
  echo "Usage: pnpm tunnel:setup <hostname>   e.g. pnpm tunnel:setup jobs.example.com" >&2
  exit 1
fi
command -v cloudflared >/dev/null || { echo "cloudflared not installed: brew install cloudflared" >&2; exit 1; }

if [[ ! -f "$CF_DIR/cert.pem" ]]; then
  echo "→ Opening the browser to authorize cloudflared with your Cloudflare account (pick the zone for $HOSTNAME)…"
  cloudflared tunnel login
fi

if ! cloudflared tunnel info "$TUNNEL" >/dev/null 2>&1; then
  echo "→ Creating tunnel '$TUNNEL'"
  cloudflared tunnel create "$TUNNEL"
fi

TUNNEL_ID="$(cloudflared tunnel info "$TUNNEL" 2>/dev/null | awk '/^ID:/ {print $2}')"
if [[ -z "$TUNNEL_ID" ]]; then
  TUNNEL_ID="$(cloudflared tunnel list -o json | python3 -c "import json,sys; print(next(t['id'] for t in json.load(sys.stdin) if t['name']=='$TUNNEL'))")"
fi

echo "→ Pointing $HOSTNAME at the tunnel (DNS CNAME)"
cloudflared tunnel route dns --overwrite-dns "$TUNNEL" "$HOSTNAME"

cat > "$CONFIG" <<YAML
tunnel: $TUNNEL_ID
credentials-file: $CF_DIR/$TUNNEL_ID.json
ingress:
  - hostname: $HOSTNAME
    service: http://127.0.0.1:$PORT
  - service: http_status:404
YAML

echo
echo "✔ Tunnel ready: https://$HOSTNAME → http://127.0.0.1:$PORT  (config: $CONFIG)"
echo
echo "Next — protect it with Cloudflare Access BEFORE going online (see README → 'Online via Cloudflare')."
