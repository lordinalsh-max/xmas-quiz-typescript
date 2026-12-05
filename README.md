# 🎄 Christmas Quiz

A live, phone-friendly family quiz. The host runs the game on a laptop or TV; family members
join on their phones with a short code and a name. The host reveals questions, players answer
against the clock, and a live scoreboard leads to a final podium.

Built as a hands-on serverless TypeScript project: AWS Lambda, API Gateway (HTTP + WebSocket),
DynamoDB single-table design, React + Vite, Terraform and CircleCI.

> **Status:** Phase 2 of 7 — pure game logic (scoring, answer matching, state machine, timing) with full unit tests.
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

_Integration, end-to-end, deployment and cost sections are added in later phases._
