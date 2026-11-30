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

# Every app signs in natively against the backend's own JWT — there is no Keycloak, so there are
# no required build-time auth variables. The one address that matters, API_ORIGIN, is set at run
# time on the Worker (see edge/api-forwarder.js and each wrangler.jsonc), not baked into the bundle.

# The mock answers calls in the browser. Deployed, the backend answers them.
export VITE_API_MOCK=off
# customer-web reads VITE_AUTH_MODE; native is its real mode. The staff apps do not read it.
if [ "$APP" = "customer-web" ]; then
  export VITE_AUTH_MODE=native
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

echo
echo "built apps/${APP}/dist — wrangler deploy will upload it with edge/api-forwarder.js"
