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

APP="${1:?usage: cf-build.sh <customer-web|banker-web|loan-ops-web>}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# package.json asks for >=20.11. Cloudflare picks its own default, which changes over time and
# has been older than that; set NODE_VERSION as a build variable if this complains.
NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "node $(node --version 2>/dev/null) is too old; this needs 20.11 or newer." >&2
  echo "Set a NODE_VERSION build variable (for example 22) on this project." >&2
  exit 1
fi
cd "$ROOT"

case "$APP" in
  customer-web|banker-web|loan-ops-web) ;;
  *) echo "unknown application: $APP" >&2; exit 1 ;;
esac

# customer-web signs in natively against the backend's own JWT, so it needs no Keycloak build
# vars. banker-web and loan-ops-web still sign in through Keycloak and do.
if [ "$APP" = "customer-web" ]; then
  NEEDED=""
else
  NEEDED="VITE_KEYCLOAK_URL VITE_KEYCLOAK_REALM"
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

# The mock answers calls in the browser. Deployed, the backend answers them.
export VITE_API_MOCK=off
if [ "$APP" = "customer-web" ]; then
  # Native sign-in: the app posts credentials to the backend's /api/auth/token and keeps the JWT.
  export VITE_AUTH_MODE=native
else
  # banker-web and loan-ops-web still redirect to Keycloak. The client id is per application.
  export VITE_AUTH_MODE=keycloak
  export VITE_KEYCLOAK_CLIENT_ID="lendflow-${APP}"
fi

# Cloudflare's build image ships Node and npm; whether pnpm is there is not something to rely on.
# Nor is corepack: it is on the PATH of plenty of machines where it cannot actually fetch a
# package manager — an old copy fails signature verification against the current registry keys,
# and the shim it installs only fails when something runs it. So each candidate is tried by
# asking it for a version, and a candidate that cannot answer is not used.
PM_VERSION="$(node -p "require('./package.json').packageManager.split('@')[1]")"
PNPM=""
if command -v pnpm >/dev/null 2>&1 && pnpm --version >/dev/null 2>&1; then
  PNPM="pnpm"
elif corepack enable >/dev/null 2>&1 && pnpm --version >/dev/null 2>&1; then
  PNPM="pnpm"
else
  echo "  pnpm is not usable here; falling back to npx pnpm@$PM_VERSION"
  PNPM="npx --yes pnpm@$PM_VERSION"
fi
if ! $PNPM --version >/dev/null 2>&1; then
  echo "could not get a working pnpm. Set a NODE_VERSION build variable, or install pnpm." >&2
  exit 1
fi
echo "  node $(node --version), pnpm $($PNPM --version)"

$PNPM install --frozen-lockfile
$PNPM --filter "@lendflow/${APP}" build

# A Keycloak bundle that still names localhost:8080 means VITE_KEYCLOAK_URL was not set and the
# committed .env default was baked in — the failure this check exists to prevent. Cheaper to catch
# here than in a browser. customer-web is skipped: it signs in natively, and the (unused) Keycloak
# fallback literal would otherwise trip this on every native build.
#
# Only the code that runs. The source maps beside it carry the original `?? 'http://localhost:8080'`
# fallback whether or not the build used it, so searching them reports a problem on every build.
if [ "$APP" != "customer-web" ] \
   && find "apps/${APP}/dist" -name '*.js' -not -name '*.map' -print0 \
   | xargs -0 grep -qF 'localhost:8080' 2>/dev/null; then
  echo >&2
  echo "The built bundle still contains localhost:8080, so something fell back to apps/${APP}/.env." >&2
  exit 1
fi

echo
echo "built apps/${APP}/dist — wrangler deploy will upload it with edge/api-forwarder.js"
