# 🎄 Christmas Quiz

A live, phone-friendly family quiz. The host runs the game on a laptop or TV; family members
join on their phones with a short code and a name. The host reveals questions, players answer
against the clock, and a live scoreboard leads to a final podium.

Built as a hands-on serverless TypeScript project: AWS Lambda, API Gateway (HTTP + WebSocket),
DynamoDB single-table design, React + Vite, Terraform and CircleCI.

> **Status:** Phase 5 of 7 — the React app: join, play, host and quiz editor, with automatic
> reconnect, tested with Jest + React Testing Library.
> See [docs/plan.md](docs/plan.md) for the full architecture and roadmap, and
> [docs/adr/](docs/adr/) for design decisions.

## Repository layout

```
apps/backend      Lambda handlers + pure game logic (Vitest)
apps/frontend     React + Vite SPA (Jest + React Testing Library)
packages/shared   zod schemas and types shared by both
docs/             plan, ADRs, guides
.circleci/        CI pipeline
```

## Prerequisites

- Node.js 26 LTS (`.nvmrc`) and npm 11
- Docker Desktop (integration tests, from Phase 3)
- Terraform ≥ 1.10 and the AWS CLI (deployment, from Phase 4)

## Running it locally

The whole app runs on your machine: the **same Lambda handlers** behind a small Node server
(`apps/backend/src/local/server.ts`) that plays API Gateway's role over plain HTTP and
WebSocket, against DynamoDB Local.

```sh
npm ci
npm run db:up            # DynamoDB Local in Docker (port 8000)
npm run dev:backend      # API on http://localhost:3001, WebSocket on ws://localhost:3001/ws
npm run dev:frontend     # app on http://localhost:5173
```

Then open http://localhost:5173/host, unlock with the local passphrase
`local-dev-passphrase` (set `HOST_PASSPHRASE` to change it), load the example quiz and start a
game. Join from another browser tab or a phone on the same network (`npm run dev:frontend --
--host`). On Windows PowerShell, if `npm` is blocked by the execution policy, use `npm.cmd`.

Useful settings for the local server: `WS_IDLE_TIMEOUT_MS` (API Gateway closes idle sockets
after 10 minutes; set it lower to reproduce that locally) and `PORT`. To point the UI at
staging instead, set `XMAS_HTTP_API_URL` and `XMAS_WS_URL` before `npm run dev:frontend`.

## How the app behaves

- **Players** join at `/join` with a 5-letter code and a name, and follow the host on `/play`.
- **The host** unlocks with the passphrase at `/host`, creates quizzes (or loads the example),
  starts a game and runs it from a TV-friendly screen that only shows the moves allowed next.
- **Phones sleep, Wi-Fi drops.** The client reconnects with backoff (immediately when the tab
  becomes visible or the device comes back online) and asks for a full `game.state`. That
  snapshot includes anything missed while away — the revealed answer, your own result, and
  whether your answer was already recorded — so a reconnect never loses anything.

## Checks and tests

| Command                | What it runs                                       |
| ---------------------- | -------------------------------------------------- |
| `npm run format:check` | Prettier                                           |
| `npm run lint`         | ESLint with type-aware `typescript-eslint` rules   |
| `npm run typecheck`    | `tsc` in every workspace                           |
| `npm run test:unit`    | Vitest (backend, shared) and Jest + RTL (frontend) |
| `npm run check`        | All of the above, in CI order                      |

### Frontend tests (Jest + React Testing Library)

`apps/frontend` tests render whole pages through the real router, with fakes behind a small
services context (API client, live connection, session storage, clock). They query the page
the way a person or screen reader would — by role, label and visible text — and drive it with
`user-event`. A `FakeConnection` lets a test push server messages in and inspect what the UI
sent. React Router 8 ships only ES modules, so Jest compiles it with SWC
(`apps/frontend/test/swcTransform.cjs` explains a one-line patch).

### Integration tests

These run the real Lambda handlers against DynamoDB Local in Docker. Each test file creates
its own table, so they run in parallel and need no cleanup.

```sh
npm run db:up              # docker compose up -d dynamodb  (port 8000)
npm run test:integration
npm run db:down
```

If DynamoDB Local isn't running, the suite stops immediately with a message saying how to
start it.

## Deployment

Everything in AWS is Terraform (`infra/`), deployed by CircleCI. Nobody runs `terraform apply`
against an environment by hand.

```
infra/bootstrap   one-off account setup, applied by a human admin: state bucket, CircleCI
                  OIDC provider, CI roles + permissions boundary (docs/runbooks/bootstrap.md)
infra/live        the application, one root module for every environment:
                  env/<env>.tfvars + backends/<env>.hcl select staging or prod
```

On every branch CircleCI runs the tests, builds once (esbuild bundles + Vite site) and runs
`terraform plan` with a read-only role. On `main` it then applies that saved plan with the
staging deploy role, uploads the site and its `config.json`, and runs a smoke test
(`scripts/smoke.mjs`) against the live endpoints. CI authenticates with OIDC: there are no
AWS access keys anywhere ([ADR 0005](docs/adr/0005-oidc-for-ci.md)).

To plan locally as an admin:

```sh
aws sso login --profile xmas-quiz-typescript
npm run build -w @xmas-quiz/backend
cd infra/live
terraform init -backend-config=backends/staging.hcl -backend-config="bucket=<state bucket>"
terraform plan -var-file=env/staging.tfvars -lock=false
```

One value is set by hand, outside Terraform: the host passphrase hash
([docs/runbooks/host-passphrase.md](docs/runbooks/host-passphrase.md)).

_End-to-end tests, prod and the cost estimate are added in later phases._
