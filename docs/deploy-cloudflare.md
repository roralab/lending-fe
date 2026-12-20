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

## 3. `API_ORIGIN`, a Secret per Worker

`API_ORIGIN` is the backend's base URL. It is **not** in `wrangler.jsonc`: this repository is
public, so it is a Worker **Secret**. Each app has two Workers, one per environment:

| environment | Worker | deploy command |
|---|---|---|
| **production** | `lendflow-<app>` | `npx wrangler deploy` |
| **dev** | `lendflow-<app>-dev` | `npx wrangler deploy --env dev` |

Set the deploy command on each Workers project to match the environment that project should serve,
then set the secret on that Worker, either in the dashboard (**Settings → Variables and Secrets →
Add**, type **Secret**) or from `apps/<app>`:

```bash
npx wrangler secret put API_ORIGIN
```

```bash
npx wrangler secret put API_ORIGIN --env dev
```

Use a secret, not a plain dashboard variable: `wrangler deploy` replaces plain variables with what
`wrangler.jsonc` declares (none), so a plain variable disappears on the next deploy, while secrets
are kept. Do not add `API_ORIGIN` to `vars` in `wrangler.jsonc` either: a var and a secret with
the same name make the deploy fail.

The value must be a **hostname on port 80 or 443** (for example `https://api.example.com`). A Worker
cannot fetch a bare IP address, and Cloudflare does not proxy arbitrary ports such as `8000`.

If `API_ORIGIN` is unset, the forwarder answers 503 and says so, rather than handing the app an
HTML page where it expected JSON. That is the error to expect if a deployed page loads but every
request fails. For `wrangler dev` on a laptop, put `API_ORIGIN=...` in a git-ignored `.dev.vars`
next to the app's `wrangler.jsonc`.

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
needs none. Set each Worker's `API_ORIGIN` secret to the matching backend URL.

## From a pull request to the live site

1. A pull request into `main` runs `.github/workflows/pr-validation.yml`: types, then, for each
   application the change reaches, the same `scripts/cf-build.sh` Cloudflare runs, and
   `edge/check.sh` against the result.
2. Merging is allowed once the `ci` check is green. That is a rule on `main` in the repository
   settings (**Settings → Rules → Rulesets**: require a pull request, require the status check
   `ci`). Without it a red pull request can still be merged.
3. `main` moves, and Cloudflare clones it, builds and deploys. It does not wait for GitHub Actions
   and does not look at its result, so nothing that runs after the merge can hold a deploy back.

No Docker image is involved. The `Dockerfile` is for running the applications beside the backend on
one box.

### Building only what changed

By default every push to `main` rebuilds all three Workers. On each one, set
**Settings → Build → Build watch paths → Include paths** to its own directory (`apps/<app>/*`) and
the paths they share:

```
packages/*
edge/*
scripts/cf-build.sh
package.json
pnpm-lock.yaml
pnpm-workspace.yaml
tsconfig.base.json
```

`pr-validation.yml` picks applications from the same list. Change both together.

## Checking it locally

```bash
pnpm --filter @lendflow/customer-web build
bash edge/check.sh customer-web
```

That runs the deployed arrangement — the Worker, its config, the bundle — in workerd on this
machine, with no Cloudflare account involved.
