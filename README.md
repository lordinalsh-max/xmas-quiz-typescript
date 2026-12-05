# 🎄 Christmas Quiz

A live, phone-friendly family quiz. The host runs the game on a laptop or TV; family members
join on their phones with a short code and a name. The host reveals questions, players answer
against the clock, and a live scoreboard leads to a final podium.

Built as a hands-on serverless TypeScript project: AWS Lambda, API Gateway (HTTP + WebSocket),
DynamoDB single-table design, React + Vite, Terraform and CircleCI.

> **Status:** Phase 3 of 7 — DynamoDB data layer and Lambda handlers, with integration tests
> against DynamoDB Local.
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

- Node.js 24 (`.nvmrc`) and npm 11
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

_End-to-end, deployment and cost sections are added in later phases._
