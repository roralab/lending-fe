# Putting the four applications on Cloudflare

Each application is a **Workers** project connected to this repository. Cloudflare clones the
repository, runs `scripts/cf-build.sh`, then runs `wrangler deploy`, which reads
`apps/<app>/wrangler.jsonc` and uploads `apps/<app>/dist` with `edge/api-forwarder.js` in front of
it. GitHub Actions does not deploy; it checks.

Not Pages. Pages serves static files and cannot run the forwarder in front of them the way this
needs, and Cloudflare now points new static and full-stack projects at Workers anyway.

## Read this first: the backend has to exist before the frontend is built

Vite does not read configuration at run time. It writes it into the bundle. So the address of
Keycloak is decided when the build runs, not when the page loads, and a bundle built before the
backend has a public address is a bundle that points at nothing.

That leaves two orders:

- **Backend first.** Get Keycloak reachable at a fixed address — the Cloudflare Tunnel hostname,
  not the box's, because the box is created and destroyed every session — then set the build
  variables below, and the next push deploys something that works.
- **Frontend first,** to get the projects running, knowing sign-in cannot work yet. Nothing is
  wasted; a later push rebuilds.

`API_ORIGIN` in step 4 is the one address that *is* decided at run time, and it only covers
`/api` and `/lab`.

## 1. One Workers project per application

Connect each to this repository. The project name decides the hostname, and those four exact
hostnames are already in `infra/keycloak/realm-lendflow.json` in the services repository, so a
different name means changing the realm too or Keycloak will refuse the redirect.

| project | root directory | build command |
|---|---|---|
| `lendflow-customer-web` | `apps/customer-web` | `bash ../../scripts/cf-build.sh customer-web` |
| `lendflow-banker-web` | `apps/banker-web` | `bash ../../scripts/cf-build.sh banker-web` |
| `lendflow-loan-ops-web` | `apps/loan-ops-web` | `bash ../../scripts/cf-build.sh loan-ops-web` |
| `lendflow-lab-web` | `apps/lab-web` | `bash ../../scripts/cf-build.sh lab-web` |

Leave the deploy command as the default `npx wrangler deploy`. It finds `wrangler.jsonc` in the
root directory.

## 2. Build variables, on each project

**Settings → Build → Variables.** This is the step that is easy to skip and expensive to skip.

| | |
|---|---|
| `VITE_KEYCLOAK_URL` | where a browser reaches Keycloak, e.g. `https://auth.example.com` |
| `VITE_KEYCLOAK_REALM` | `lendflow` |
| `VITE_MAILPIT_URL` | customer-web only — the panel reads the one-time code from it |
| `VITE_LAB_URL` | customer-web only — where a browser reaches `lab-api` |
| `VITE_BANKER_URL` | customer-web only — where the panel links to the banker workbench |

They are not secrets. Vite writes every one of them into the bundle, where anyone who opens the
page can read them. They are variables so they can be changed without a commit.

Why `cf-build.sh` exists rather than a plain `pnpm build`: `apps/<app>/.env` is **committed**, and
holds localhost addresses, because that is what a laptop needs. A build that does not set these
variables therefore does not fail — it succeeds, and ships a production bundle that asks the
visitor's own machine for Keycloak. The script stops before building if one is missing, and stops
after building if `localhost:8080` is still in the compiled code.

## 3. What the forwarder is

`edge/api-forwarder.js` is the Worker. `wrangler.jsonc` points `main` at it and binds the bundle
as `ASSETS`, with `run_worker_first` so it sees every request. It forwards `/api` and `/lab` to
`API_ORIGIN` and serves everything else from the bundle, so the browser talks to one origin and
there is no CORS to configure for those two prefixes.

Two prefixes, not one: the three customer-facing applications call `/api`, and `lab-web` calls
`/lab` and nothing else.

## 4. `API_ORIGIN`, on each project

The one thing decided at run time. **Settings → Variables and Secrets**, for Production:

| project | `API_ORIGIN` |
|---|---|
| `lendflow-customer-web` | the tunnel hostname for `customer-api` |
| `lendflow-banker-web` | the tunnel hostname for `banker-api` |
| `lendflow-loan-ops-web` | the tunnel hostname for `loan-api` |
| `lendflow-lab-web` | the tunnel hostname for `lab-api` |

Unset, the forwarder answers 503 and says so rather than handing the application an HTML page
where it expected JSON. That is the error to expect if a deployed page loads but every request
fails.

## 5. The backend has to allow these origins

Two settings in the services repository, both already parameterised:

- `CORS_ALLOWED_ORIGINS` — the deployed web origins, comma separated. `/api` and `/lab` go
  through the forwarder and need no CORS, but the customer application calls `VITE_LAB_URL` and
  `VITE_MAILPIT_URL` directly, cross-origin, so `lab-api` has to allow its origin. (Mailpit
  already answers any origin; it holds nothing but test mail.)
- `infra/keycloak/realm-lendflow.json` — each client's `redirectUris` and `webOrigins`. Keycloak
  reads this file only when it has no realm yet, so on a Keycloak that has already started,
  change it in Keycloak rather than in the file.

## What GitHub Actions still does

It does not deploy. On a push it checks types and the shared sample files, builds every
application that changed with placeholder addresses, runs the forwarder through `wrangler dev`
against the real `wrangler.jsonc`, and separately builds, boots and publishes an image of each
application to GHCR.

Those images have nothing to do with Cloudflare. They are for running the applications beside the
services on one box, and for the end-to-end suite. See the `Dockerfile`.

## Checking it locally

```bash
pnpm --filter @lendflow/customer-web build
bash edge/check.sh customer-web
```

That runs the deployed arrangement — the Worker, its config, the bundle — in workerd on this
machine, with no Cloudflare account involved.
