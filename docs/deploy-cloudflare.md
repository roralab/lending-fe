# Putting the three applications on Cloudflare

Each application is a **Workers** project connected to this repository. Cloudflare clones the
repository, runs `scripts/cf-build.sh`, then runs `wrangler deploy`, which reads
`apps/<app>/wrangler.jsonc` and uploads `apps/<app>/dist` with `edge/api-forwarder.js` in front of
it. GitHub Actions does not deploy; it checks.

Not Pages. Pages serves static files and cannot run the forwarder in front of them the way this
needs, and Cloudflare now points new static and full-stack projects at Workers anyway.

## The shape of it

The front end runs on **Cloudflare**; the backend — a single monolith, `lendflow-api` — runs on
**AWS**, in two environments, **dev** and **prod**. The browser never calls AWS directly. It calls
`/api` on its own Cloudflare origin, and `edge/api-forwarder.js` (the Worker) forwards `/api` to
`API_ORIGIN`, the backend's base URL. Everything else is served from the built bundle.

```
browser ──/api──▶ Cloudflare Worker (forwarder) ──API_ORIGIN──▶ AWS backend (dev or prod)
        ◀─assets─ Cloudflare Worker (static bundle)
```

Two consequences fall out of this:

- **No CORS for `/api`.** The browser and the assets share an origin, and the Worker calls the
  backend server-side, so the backend needs no CORS configuration for `/api`. (A browser-direct
  cross-origin call — none exist today — would be the only thing that needs it.)
- **`API_ORIGIN` is the one address that matters, and it is set at run time**, not baked into the
  bundle. Pointing an app at a different backend is a variable change, not a rebuild.

Because the backend is one monolith (not the old `customer-api`/`banker-api`/`loan-api` split), all
three apps use the **same** `API_ORIGIN` within an environment.

> **Auth is not wired yet.** The backend uses native JWT; the front end still only has `mock` and
> `keycloak` auth modes. A deployed app will load and reach `/api`, but sign-in will not work until
> a native-JWT auth mode is added. Everything below is the deploy plumbing, which is independent of
> that.

## 1. Build variables, and why `cf-build.sh` exists

Vite does not read configuration at run time — it writes it into the bundle. `apps/<app>/.env` is
**committed** and holds localhost addresses, because that is what a laptop needs, so a build that
sets no variables does not fail: it succeeds and ships a bundle full of `localhost`. `cf-build.sh`
stops before building if a required build variable is missing, and after building if `localhost`
still appears in the compiled code.

These are build variables, set under **Settings → Build → Variables** on each Workers project. They
are not secrets — Vite writes them into the bundle where anyone can read them. (`API_ORIGIN` is
**not** here; it is a run-time Worker variable, covered in step 3.)

## 2. One Workers project per application

Connect each to this repository.

| project | root directory | build command |
|---|---|---|
| `lendflow-customer-web` | `apps/customer-web` | `bash ../../scripts/cf-build.sh customer-web` |
| `lendflow-banker-web` | `apps/banker-web` | `bash ../../scripts/cf-build.sh banker-web` |
| `lendflow-loan-ops-web` | `apps/loan-ops-web` | `bash ../../scripts/cf-build.sh loan-ops-web` |

## 3. `API_ORIGIN`, per environment

This is the step that makes dev and prod differ. Each app's `wrangler.jsonc` declares two
environments:

| environment | where `API_ORIGIN` is set | deploy command |
|---|---|---|
| **production** | top-level `vars` in `wrangler.jsonc` | `npx wrangler deploy` |
| **dev** | the `env.dev` override in `wrangler.jsonc` | `npx wrangler deploy --env dev` |

Set the deploy command on each Workers project to match the environment that project should serve.
(With two environments defined, a bare `wrangler deploy` warns that no target was specified and
falls back to the top-level — production — config; `npx wrangler deploy --env=""` says the same
thing explicitly and silences the warning.) The committed values are `REPLACE_WITH_*_BACKEND`
placeholders — put the real AWS URLs there, or
override them per project under **Settings → Variables and Secrets**. A dashboard variable wins over
the committed one.

`API_ORIGIN` is not a secret (the browser never sees it), so keeping it in `wrangler.jsonc` under
version control is deliberate: dev and prod backends are visible in the diff. If unset, the
forwarder answers 503 and says so, rather than handing the app an HTML page where it expected JSON.
That is the error to expect if a deployed page loads but every request fails.

## 4. The backend, on AWS, in two environments

The backend is `lendflow-api`. Its `Dockerfile` builds one image (defaulting `APP_ENV=prod`); run
it twice, once per environment, with different environment variables. Everything is read from the
environment — see `lendflow-api/.env.example` — so dev and prod differ only in their values:

| | dev | prod |
|---|---|---|
| `APP_ENV` | `dev` | `prod` (fails fast if a required secret is empty) |
| `DATABASE_URL` | the dev database | the prod database |
| `JWT_SECRET` | a dev secret | a long random secret (**required**) |
| `BUSINESS_DATE_INITIAL`, `OTP_MODE`, storage, mail | as the simulation needs | as the simulation needs |

`CORS_ORIGINS` is only consulted for browser-direct calls; `/api` goes through the forwarder and
needs none. Point each Cloudflare Worker environment's `API_ORIGIN` at the matching backend URL.

## What GitHub Actions still does

It does not deploy. On a push it checks types and the shared sample files, builds every application
that changed with placeholder addresses, runs the forwarder through `wrangler dev` against the real
`wrangler.jsonc`, and separately builds, boots and publishes an image of each application to GHCR.

Those images have nothing to do with Cloudflare. They are for running the applications beside the
backend on one box, and for the end-to-end suite. See the `Dockerfile`.

## Checking it locally

```bash
pnpm --filter @lendflow/customer-web build
bash edge/check.sh customer-web
```

That runs the deployed arrangement — the Worker, its config, the bundle — in workerd on this
machine, with no Cloudflare account involved.
