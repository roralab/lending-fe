#!/usr/bin/env bash
#
# The build command for a Cloudflare Workers project. One application per project:
#
#   bash ../../scripts/cf-build.sh customer-web
#
# Cloudflare clones the repository and runs this, then runs `wrangler deploy`, which reads
# apps/<app>/wrangler.jsonc and uploads apps/<app>/dist beside the forwarder.
#
# It exists for one reason. Vite does not read configuration at run time, it writes it into the
# bundle — and apps/<app>/.env is committed, holding localhost addresses, because that is what a
# laptop needs. A build that does not set these variables therefore does not fail. It succeeds,
# and quietly ships a production bundle that asks a visitor's own machine for Keycloak.
#
# Set them under Settings -> Build -> Variables on each Workers project. An environment variable
# wins over the committed .env, which is checked below rather than assumed.
set -euo pipefail

APP="${1:?usage: cf-build.sh <customer-web|banker-web|loan-ops-web|lab-web>}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

case "$APP" in
  customer-web|banker-web|loan-ops-web|lab-web) ;;
  *) echo "unknown application: $APP" >&2; exit 1 ;;
esac

# Every application signs in through Keycloak. Only the customer application links to the others,
# so the rest are required for it alone.
NEEDED="VITE_KEYCLOAK_URL VITE_KEYCLOAK_REALM"
if [ "$APP" = "customer-web" ]; then
  NEEDED="$NEEDED VITE_MAILPIT_URL VITE_LAB_URL VITE_BANKER_URL"
fi

missing=""
for v in $NEEDED; do
  eval "value=\${$v:-}"
  if [ -z "$value" ]; then
    missing="$missing $v"
  else
    echo "  $v = $value"
  fi
done

if [ -n "$missing" ]; then
  cat >&2 <<EOF

Not set as build environment variables:$missing

Cloudflare dashboard -> this Worker -> Settings -> Build -> Variables.

They are not secrets. Vite writes every one of them into the bundle, where anyone who opens the
page can read them. They are variables so they can be changed without a commit.

Stopping here on purpose. Without them the build would succeed and apps/$APP/.env would supply
localhost addresses instead, which is correct on a laptop and wrong on the internet.
EOF
  exit 1
fi

# The client id is per application and never varies, so it is set here rather than asked for.
export VITE_KEYCLOAK_CLIENT_ID="lendflow-${APP}"
export VITE_LAB_CLIENT_ID="lendflow-lab-web"
# The mock answers calls in the browser. Deployed, the services answer them.
export VITE_API_MOCK=off
export VITE_AUTH_MODE=keycloak

corepack enable >/dev/null 2>&1 || true
pnpm install --frozen-lockfile
pnpm --filter "@lendflow/${APP}" build

# A bundle that still names localhost means a variable was read from the committed .env after all,
# which is the failure this script exists to prevent. Cheaper to catch here than in a browser.
#
# Only the code that runs. The source maps beside it carry the original text, where the literal
# `?? 'http://localhost:8080'` fallback appears whether or not the build used it, so searching
# them reports a problem on every successful build.
if find "apps/${APP}/dist" -name '*.js' -not -name '*.map' -print0 \
   | xargs -0 grep -qF 'localhost:8080' 2>/dev/null; then
  echo >&2
  echo "The built bundle still contains localhost:8080, so something fell back to apps/${APP}/.env." >&2
  exit 1
fi

echo
echo "built apps/${APP}/dist — wrangler deploy will upload it with edge/api-forwarder.js"
