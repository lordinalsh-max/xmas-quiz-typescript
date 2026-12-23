# 🎄 Christmas Quiz

A live, phone-friendly family quiz. The quizmaster runs the game from their own screen;
family members join on their phones with a short code and a name. The quizmaster reads each
question aloud, then opens answers: players race the clock for 100 points down to 1, and a live
scoreboard leads to a final podium.

Built as a hands-on serverless TypeScript project: AWS Lambda, API Gateway (HTTP + WebSocket),
DynamoDB single-table design, React + Vite, Terraform and CircleCI.

> **Status:** all 7 phases done — staging and prod, a Cypress end-to-end test that plays a
> whole game on staging before every prod release, a manual approval gate, alarms and a budget,
> and a WebSocket heartbeat with a [Wireshark debugging guide](docs/debugging-with-wireshark.md).
> See [docs/plan.md](docs/plan.md) for the full architecture and roadmap, and
> [docs/adr/](docs/adr/) for design decisions.

## Repository layout

```
apps/backend      Lambda handlers + pure game logic (Vitest)
apps/frontend     React + Vite SPA (Jest + React Testing Library)
packages/shared   zod schemas and types shared by both
e2e               Cypress end-to-end test (host in the browser, players over WebSockets)
infra/            Terraform: bootstrap (account setup) and live (the app, per environment)
scripts/          post-deploy smoke test
docs/             plan, ADRs, runbooks, guides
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
- **The host** unlocks with the passphrase at `/host`, creates and edits quizzes (or loads the example),
  starts a game and runs it from a private screen that only shows the moves allowed next.
  It shows each question in full to read aloud, so keep it off the TV.
- **Phones never receive the question text**, only its number, and get the choices, picture or
  answer box once the host opens answers ([ADR 0016](docs/adr/0016-quizmaster-led-questions.md)).
- **Phones sleep, Wi-Fi drops.** The client reconnects with backoff (immediately when the tab
  becomes visible or the device comes back online) and asks for a full `game.state`. That
  snapshot includes anything missed while away — the revealed answer, your own result, and
  whether your answer was already recorded — so a reconnect never loses anything.
- **Quiet phones stay connected.** API Gateway drops a WebSocket after 10 idle minutes, so the
  client sends `ping` every minute; if nothing comes back within 10 s (a "half-open" socket
  after a network switch) it reconnects. See
  [docs/debugging-with-wireshark.md](docs/debugging-with-wireshark.md) for watching this on
  the wire.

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

### End-to-end test (Cypress)

`e2e/cypress/e2e/fullGame.cy.ts` plays a whole game against a running site. Cypress drives
the **host's screen** in a real browser — unlock, start the quiz, open answers, reveal, scores, podium —
while two **players are simulated in Node** (`e2e/src/players.ts`) through `cy.task`: they
join over the HTTP API and answer over a WebSocket, exactly as a phone does. Cypress can only
drive one browser, and the phone UI is already covered by the React Testing Library tests.

The only input is the site URL; the API URLs come from the site's own `/config.json`.

```sh
# against the local servers above (uses the local passphrase)
npm run e2e -w @xmas-quiz/e2e
# against staging
CYPRESS_BASE_URL=https://<staging site> E2E_HOST_PASSPHRASE=… npm run e2e -w @xmas-quiz/e2e
```

The test reuses one quiz, found by title, so repeated runs don't fill the environment with
quizzes. The first `npm ci` downloads Cypress's browser binary (`npx cypress install` if it
was skipped).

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

```
every branch:  install → lint + typecheck ∥ unit → integration → build → plan staging
main only:     deploy staging → e2e staging ∥ smoke staging → plan prod
               → ⏸ approve in CircleCI → deploy prod → smoke prod
```

On every branch CircleCI runs the tests, builds once (esbuild bundles + Vite site) and runs
`terraform plan` with a read-only role, so a pull request shows its infrastructure diff. On
`main` it applies that saved plan to staging, uploads the site and its `config.json`, then
runs the smoke test (`scripts/smoke.mjs`, no secrets needed) and the Cypress game in
parallel. Only if both pass does it plan prod and wait for a person to read that plan (a job
artifact) and click **Approve**; the same saved plan is then applied to prod and smoke-tested
([ADR 0010](docs/adr/0010-promotion-to-prod.md)). CI authenticates with OIDC: there are no
AWS access keys anywhere ([ADR 0005](docs/adr/0005-oidc-for-ci.md)).

Prod differs from staging only in `infra/live/env/prod.tfvars`: the table has deletion
protection and point-in-time recovery, and the API accepts only its own site's origin.

### Alarms and budget

CloudWatch alarms can email (through an SNS topic) when any Lambda errors or is
throttled, the HTTP API returns a 5xx, the WebSocket API fails to run a route, or DynamoDB
throttles — one occurrence in five minutes is enough, and an "OK" email follows recovery.
They were a proof of concept and are **off in both environments** to stay inside the
CloudWatch free tier; set `alarms_enabled = true` in an environment's tfvars to bring them
back. An account-wide AWS Budget emails at 80% of $5 actual spend or a forecast over $5
([ADR 0011](docs/adr/0011-alarms-and-budget.md)). Both email addresses are private, so they
are supplied as a CircleCI variable and an untracked `*.auto.tfvars` file, never committed.

To plan locally as an admin:

```sh
aws sso login --profile xmas-quiz-typescript
npm run build -w @xmas-quiz/backend
cd infra/live
terraform init -backend-config=backends/staging.hcl -backend-config="bucket=<state bucket>"
terraform plan -var-file=env/staging.tfvars -lock=false
```

One value per environment is set by hand, outside Terraform: the host passphrase hash
([docs/runbooks/host-passphrase.md](docs/runbooks/host-passphrase.md)). CircleCI's
variables are listed in [docs/runbooks/bootstrap.md](docs/runbooks/bootstrap.md).

## Cost

Estimates from AWS list prices (December 2026), for staging plus prod, a handful of games a
year with about 15 players. Not measured: check Cost Explorer after Christmas.

| Item                                                             | Per month |
| ---------------------------------------------------------------- | --------- |
| CloudWatch alarms: off (19 metrics − 10 free × $0.10 if enabled) | $0.00     |
| Lambda, API Gateway, DynamoDB on-demand, CloudWatch Logs (idle)  | $0.00     |
| S3 site (≈1 MB) and CloudFront (free tier)                       | < $0.01   |
| DynamoDB point-in-time recovery on prod (table is a few KB)      | < $0.01   |
| SNS email, SSM standard parameters, Budgets without actions      | $0.00     |
| **Fixed total**                                                  | **≈ $0**  |

**One game** (15 players, 30 questions): roughly 1,500 Lambda invocations, 5,000 WebSocket
messages and connection-minutes in the low thousands, and a few thousand DynamoDB reads and
writes, plus one heartbeat ping per phone per minute (about 1,400 more invocations for a
90-minute game) — about one cent, much of it inside the free tier. Everything scales to zero
between games: there are no servers, NAT gateways or load balancers. Turning the alarms back
on (`alarms_enabled = true`) would add about $0.90 a month for one environment, $1.90 for both.
