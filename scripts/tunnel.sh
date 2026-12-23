#!/usr/bin/env bash
# Serve JobLoop over a Cloudflare quick tunnel.
#
#   ./scripts/tunnel.sh
#
# Starts a production build on PORT (3100 by default) and opens a tunnel to
# it, printing the public URL. Ctrl-C stops both.
#
# Quick tunnels are disposable: Cloudflare hands out a random hostname and
# drops the registration without warning, so the URL changes every run and an
# old one can stop working while the process is still alive. That is what this
# script is for. A stable hostname needs a named tunnel, which needs a domain
# on Cloudflare.
#
# Refuses to start without an account, because a tunnel URL is public and the
# first thing a stranger reaching the app would see is the sign-up page.

set -euo pipefail
cd "$(dirname "$0")/.."

PORT="${PORT:-3100}"
DIST=".next-prod"
CLOUDFLARED="${CLOUDFLARED:-$HOME/.local/bin/cloudflared}"

# --- refuse to expose an app nobody owns ----------------------------------
# With no account, whoever opens the tunnel URL first can sign up and own the
# install. Making one here, before the address exists, closes that window.
accounts="$(npx tsx --env-file=.env scripts/account.ts list 2>/dev/null | grep -cv '^No accounts' || true)"
if [ "${accounts:-0}" -eq 0 ]; then
  echo "There are no accounts on this install yet."
  echo
  echo "A tunnel URL is public. If the first person to open it is not you,"
  echo "they sign up and the install is theirs."
  echo
  echo "Create yours first, then run this again:"
  echo "  npm run account:create -- you@example.com \"Your Name\""
  exit 1
fi

# --- refuse to expose open signup -----------------------------------------
# Without a code, anyone who finds the URL can create an account, and every
# AI call they make bills the keys in this .env.
code="$(grep -E '^SIGNUP_CODE=' .env 2>/dev/null | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
if [ -z "$code" ]; then
  echo "SIGNUP_CODE is not set in .env."
  echo
  echo "Sign-up is open, and every account's AI calls bill the keys in this"
  echo ".env. On a public URL that is an invitation to spend your money."
  echo
  echo "Set one and run this again:"
  echo "  echo 'SIGNUP_CODE=\"$(head -c 12 /dev/urandom | base64 | tr -d '/+=')\"' >> .env"
  exit 1
fi

# A reset link has to point at the public address, not at localhost.
if ! grep -qE '^APP_URL=' .env; then
  echo "APP_URL is not set in .env — password-reset links would point at localhost."
  echo "The tunnel hostname changes every run, so set it after this prints the URL,"
  echo "or use a named tunnel on your own domain for a stable one."
  echo
fi

if [ ! -x "$CLOUDFLARED" ]; then
  echo "cloudflared not found at $CLOUDFLARED"
  echo "Install it:"
  echo "  mkdir -p ~/.local/bin && curl -sL -o ~/.local/bin/cloudflared \\"
  echo "    https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64"
  echo "  chmod +x ~/.local/bin/cloudflared"
  exit 1
fi

# --- build, unless one is already there -----------------------------------
if [ ! -d "$DIST" ] || [ "${REBUILD:-}" = "1" ]; then
  echo "Building…"
  NEXT_DIST_DIR="$DIST" npx next build >/dev/null
fi

cleanup() { kill "${APP_PID:-}" "${TUNNEL_PID:-}" 2>/dev/null || true; }
trap cleanup EXIT INT TERM

echo "Starting the app on :$PORT…"
NEXT_DIST_DIR="$DIST" PORT="$PORT" npm start >/tmp/jobloop-app.log 2>&1 &
APP_PID=$!

for _ in $(seq 1 40); do
  if curl -s -o /dev/null --max-time 2 "http://localhost:$PORT/"; then break; fi
  sleep 0.5
done

echo "Opening the tunnel…"
"$CLOUDFLARED" tunnel --url "http://localhost:$PORT" --no-autoupdate >/tmp/jobloop-tunnel.log 2>&1 &
TUNNEL_PID=$!

url=""
for _ in $(seq 1 60); do
  url="$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' /tmp/jobloop-tunnel.log 2>/dev/null | head -1 || true)"
  [ -n "$url" ] && break
  sleep 1
done

if [ -z "$url" ]; then
  echo "The tunnel did not come up. Last lines:"
  tail -15 /tmp/jobloop-tunnel.log
  exit 1
fi

echo
echo "  $url"
echo "  sign in with the account you created"
echo
echo "Ctrl-C to stop. Logs: /tmp/jobloop-app.log, /tmp/jobloop-tunnel.log"
wait "$TUNNEL_PID"
