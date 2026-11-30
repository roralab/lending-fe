# lendflow-web

The front end of LendFlow: three React applications, the component library they share, and the
end-to-end suite that drives them.

The services they call live in a separate repository, **lendflow-services**.

## What is here

| | |
|---|---|
| `apps/customer-web` | what a borrower sees — port 5101 |
| `apps/banker-web` | the banker workbench — port 5102 |
| `apps/loan-ops-web` | operations: disbursement, payments, end of day — port 5103 |
| `packages/ui` | the shared components; no dependencies of its own, React as a peer |
| `e2e/` | Playwright, with `@axe-core/playwright` for the accessibility pass |
| `test-data/` | sample ID photos and documents the uploads need |

React 19, Vite 7, TypeScript 5.9, TanStack Query 5, React Router 7, oidc-client-ts for PKCE.
pnpm workspace.

## Running it

```bash
pnpm install
pnpm dev:customer     # or dev:banker, dev:ops; pnpm dev runs all three
```

The customer application can run **with no back end at all**: MSW intercepts every call and a
simulated bank answers, including the banker and the loan service. That is `pnpm dev:customer`
with `VITE_API_MOCK=on`, and it is the fastest way to work on a screen.

Against the real services, start the stack from the **lendflow-services** clone — the line below
assumes it sits beside this one:

```bash
cd ../lendflow-services/infra && docker compose up -d
```

## Checking it

```bash
pnpm -r typecheck
pnpm test:e2e          # needs the services running
bash test-data/check.sh
```

## What crosses to lendflow-services, and what holds it together

Two things are written down twice, once on each side, with nothing but care keeping them equal:

1. **The DTO shapes.** `apps/*/src/api/types.ts` here mirrors `Dtos.java` and `BankerDtos.java`
   over there. Nothing generates one from the other. The services publish an OpenAPI document at
   `/api/openapi.json`; generating these types from it is the fix, and it is not done yet. Until
   it is, a field renamed in a service is found by a failing request, not by a failing build.
2. **The customer-facing wording.** `apps/customer-web/src/shared/messages.ts` here and
   `platform-common/.../msg/Msg.java` over there must hold identical strings. No test enforces it.

One thing is copied and *is* checked:

3. **`test-data/`.** The Playwright uploads read these sample files; so do the Java persona
   simulator and the smoke scripts in the other repository. Each copy carries `MANIFEST.sha256`,
   and `bash test-data/check.sh` fails if this copy has drifted. Change a sample file
   deliberately, run `check.sh --update`, and copy the manifest to the other repository in the
   same change.

Run `bash test-data/check.sh` in CI on both sides.
