# 🎄 Christmas Quiz

A live, phone-friendly family quiz. The host runs the game on a laptop or TV; family members
join on their phones with a short code and a name. The host reveals questions, players answer
against the clock, and a live scoreboard leads to a final podium.

Built as a hands-on serverless TypeScript project: AWS Lambda, API Gateway (HTTP + WebSocket),
DynamoDB single-table design, React + Vite, Terraform and CircleCI.

> **Status:** Phase 4 of 7 — Terraform for staging, deployed from CircleCI with OIDC.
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

## Getting started

```sh
npm ci
npm run dev -w @xmas-quiz/frontend   # http://localhost:5173
```

## Checks and tests

| Command                | What it runs                                       |
| ---------------------- | -------------------------------------------------- |
| `npm run format:check` | Prettier                                           |
| `npm run lint`         | ESLint with type-aware `typescript-eslint` rules   |
| `npm run typecheck`    | `tsc` in every workspace                           |
| `npm run test:unit`    | Vitest (backend, shared) and Jest + RTL (frontend) |
| `npm run check`        | All of the above, in CI order                      |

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
