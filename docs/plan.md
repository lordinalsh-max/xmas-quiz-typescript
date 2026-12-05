# Christmas Quiz – agreed plan

Status: approved 2026-12-05. Region `eu-west-2`. Repo `lordinalsh-max/xmas-quiz-typescript`.

## Architecture

```mermaid
flowchart LR
  subgraph Clients
    H[Host browser<br/>laptop / TV]
    P[Player phones<br/>x ~15]
  end
  subgraph Edge
    CF[CloudFront] --> S3[(S3 bucket<br/>React build + config.json)]
  end
  subgraph API
    HTTP[API Gateway<br/>HTTP API]
    WS[API Gateway<br/>WebSocket API]
  end
  subgraph Lambdas["Lambda (Node, arm64, esbuild)"]
    LQ[quizApi]
    LG[createGame]
    LJ[joinGame]
    LH[health]
    LC[wsConnect]
    LD[wsDisconnect]
    LM[wsMessage]
  end
  DDB[(DynamoDB<br/>single table, on-demand, TTL)]
  SSM[(SSM Parameter<br/>host passphrase hash)]
  CW[CloudWatch Logs + Alarms] --> SNS[SNS topic → email]
  H & P --> CF
  H & P -- REST --> HTTP
  H & P <-- wss:// --> WS
  HTTP --> LQ & LG & LJ & LH
  WS -- $connect --> LC
  WS -- $disconnect --> LD
  WS -- $default --> LM
  LQ & LG & LJ & LC & LD & LM --> DDB
  LM -- PostToConnection --> WS
  LQ & LG -.-> SSM
```

- REST: create/edit quiz, create game, join game, health. WebSocket: everything in-game.
- Timing is host-driven; server stores `deadline`; no server-side timers. Answers later than
  `deadline + 1.5s` are rejected. Speed bonus uses server receive time.
- Host passphrase hash in SSM (never committed); `createGame` returns a `hostToken`.
  `joinGame` returns `playerId` + `playerToken` (sessionStorage) so a player can reconnect.
- `packages/shared` holds zod schemas + message types used by both frontend and backend.
- Runtime `config.json` written to S3 at deploy → build once, deploy many.
- HTTP API stage throttling as cost guard.

### State machine

`LOBBY → ROUND_INTRO → QUESTION_OPEN → QUESTION_CLOSED → ANSWER_REVEALED → SCOREBOARD → (next) … → FINISHED`.
`transition(state, command, { now, layout }): Result<GameState, TransitionError>` — pure.
Implemented in `apps/backend/src/domain/gameState.ts`. Question indexes are global across
rounds. `next` within a round opens the next question directly; crossing into a new round goes
via `ROUND_INTRO`; `next` is also allowed from `ANSWER_REVEALED` (skip the scoreboard);
`revealAnswer` is allowed straight from `QUESTION_OPEN`; `endGame` works from any phase except
`FINISHED`.

### Scoring

Correct = 1000 + speed bonus `round(500 × (1 − elapsed/limit))` clamped 0..500. Answers in the
1.5 s grace period after the deadline score the base 1000 only.

Free text is normalised (Unicode accents removed, case, punctuation, `&` → "and", leading
"the/a/an") and matched against the accepted answers. One edit is forgiven for accepted answers
of 5+ characters that aren't numbers. Two edits are **not** forgiven, because that would make
"Dancer" match "Prancer"; spelling variants such as "Rudolf" must be added as accepted answers.
Stretch: host override.

## DynamoDB

| #    | Access pattern                                  |
| ---- | ----------------------------------------------- |
| AP1  | Create/update quiz with questions               |
| AP2  | Get quiz with all questions                     |
| AP3  | List quizzes newest first                       |
| AP4  | Create game with unique join code               |
| AP5  | Join code → gameId                              |
| AP6  | Join game (unique names per game)               |
| AP7  | Load full game state                            |
| AP8  | Store connection                                |
| AP9  | List a game's connections (broadcast — hottest) |
| AP10 | connectionId → game (on `$disconnect`)          |
| AP11 | Transition state with optimistic concurrency    |
| AP12 | Submit answer at most once                      |
| AP13 | All answers for a question                      |
| AP14 | Scoreboard                                      |
| AP15 | Expire games (TTL)                              |

| Entity            | PK            | SK                            | GSI1PK / GSI1SK           |
| ----------------- | ------------- | ----------------------------- | ------------------------- |
| Quiz meta         | `QUIZ#<id>`   | `META`                        | `QUIZZES` / `<createdAt>` |
| Quiz question     | `QUIZ#<id>`   | `Q#<round:02>#<q:03>`         | –                         |
| Join code         | `CODE#<code>` | `CODE`                        | –                         |
| Game meta         | `GAME#<id>`   | `META`                        | –                         |
| Question snapshot | `GAME#<id>`   | `SNAPSHOT`                    | –                         |
| Player            | `GAME#<id>`   | `PLAYER#<playerId>`           | –                         |
| Name lock         | `GAME#<id>`   | `NAME#<lower>`                | –                         |
| Answer            | `GAME#<id>`   | `ANSWER#<qIdx:03>#<playerId>` | –                         |
| Connection        | `GAME#<id>`   | `CONN#<connId>`               | `CONN#<connId>` / `CONN`  |

TTL attribute `expiresAt` on game/code/connection items (created + 48h, refreshed on activity).

## WebSocket protocol

Client → server: `sync`, `ping`, `player.submitAnswer`, `host.command`.
Server → client: `game.state`, `lobby.playerJoined`, `round.started`, `question.opened`, `answer.ack`,
`answers.progress`, `question.closed`, `answer.revealed`, `scoreboard.updated`,
`game.finished`, `pong`, `error`.
`$connect` can't send messages, so the client sends `sync` after `open`.

## Repo layout

`apps/backend` (domain / data / ports / handlers / adapters / local), `apps/frontend`,
`packages/shared`, `e2e/`, `infra/{bootstrap,modules,live}`, `docs/{adr,…}`.

## Testing trophy

Static (tsc strict, ESLint, Prettier) → Unit (Vitest BE, Jest+RTL FE) → **Integration**
(Vitest + DynamoDB Local; RTL page tests with fake socket) → E2E (Cypress vs staging, players
simulated via `cy.task` WebSocket clients) → post-deploy smoke.

## CI/CD

`install → [lint+typecheck ∥ unit] → integration → build → plan-staging → apply-staging →
e2e-staging → smoke-staging → plan-prod → hold → apply-prod → smoke-prod`.
OIDC roles: plan (read-only), staging deploy, prod deploy (restricted context).

## ADRs

0001 single-table · 0002 WebSocket vs polling · 0003 Lambda vs containers ·
0004 two test runners · 0005 OIDC · 0006 host-driven timing · 0007 DynamoDB Local in CI ·
0008 Terraform environments.

## Phases

1. Repo setup, lint, Vitest/Jest config, CircleCI static + unit.
2. Pure game logic with full unit tests.
3. DynamoDB data layer + handlers + integration tests.
4. Terraform staging + CircleCI deploy. (Prereq: non-root admin via IAM Identity Center.)
5. React frontend + Jest/RTL; basic reconnect + `sync`.
6. Cypress e2e, prod, alarms, smoke tests.
7. Wireshark guide + heartbeat.
