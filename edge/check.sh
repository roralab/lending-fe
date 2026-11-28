#!/usr/bin/env bash
#
# Runs edge/api-forwarder.js the way it is actually deployed — as the Worker in front of a Workers
# project's static assets, through `wrangler dev`, reading apps/<app>/wrangler.jsonc — and checks
# the three things that need no backend running:
#
#   * a static file comes from the bundle;
#   * a deep link resolves to index.html rather than 404;
#   * both forwarded prefixes, /api and /lab, with no API_ORIGIN set say so, instead of falling
#     through to the bundle and handing the application an HTML page where it expected JSON.
#
# The second is the one worth having. lab-web calls /lab and nothing else, so a forwarder that
# handles only /api leaves every screen in it broken while the other three applications look
# fine — which is exactly how it was missed once.
#
# The forwarding path itself needs the services, so it is not checked here. A reviewer who wants
# to see it can set API_ORIGIN and repeat the call by hand.
#
# Usage: bash edge/check.sh [app]     (default: customer-web)
set -euo pipefail

APP="${1:-customer-web}"
PORT="${EDGE_CHECK_PORT:-8788}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DIST="$ROOT/apps/$APP/dist"

if [ ! -f "$DIST/index.html" ]; then
  echo "no bundle at $DIST — build it first: pnpm --filter @lendflow/$APP build" >&2
  exit 1
fi

LOG="$(mktemp)"
# From the application's own directory, so wrangler picks up its wrangler.jsonc — the same file
# Cloudflare reads when it deploys. --local keeps it in workerd on this machine, with no account.
( cd "$ROOT/apps/$APP" && pnpm exec wrangler dev --local --port "$PORT" --ip 127.0.0.1 ) \
  > "$LOG" 2>&1 &
WRANGLER=$!
cleanup() {
  kill "$WRANGLER" 2>/dev/null || true
  wait "$WRANGLER" 2>/dev/null || true
}
trap cleanup EXIT

B="http://127.0.0.1:$PORT"
for _ in $(seq 1 90); do
  if curl -sf -o /dev/null "$B/" 2>/dev/null; then break; fi
  sleep 1
done
if ! curl -sf -o /dev/null "$B/"; then
  echo "wrangler never answered on $PORT:" >&2
  cat "$LOG" >&2
  exit 1
fi

fail=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then
    printf '  ok    %s\n' "$1"
  else
    printf '  FAIL  %s: expected %s, got %s\n' "$1" "$2" "$3"
    fail=1
  fi
}

echo "edge forwarder, $APP:"
check "the bundle is served" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B/")"
check "a deep link resolves to the application" 200 "$(curl -s -o /dev/null -w '%{http_code}' "$B/app/requests")"
check "a deep link is index.html, not a stray 200" \
  "yes" "$(curl -s "$B/app/requests" | grep -q '<!doctype html>' && echo yes || echo no)"
check "/api with no origin configured is reported" 503 \
  "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/me")"
check "/lab with no origin configured is reported" 503 \
  "$(curl -s -o /dev/null -w '%{http_code}' "$B/lab/state")"

exit $fail
