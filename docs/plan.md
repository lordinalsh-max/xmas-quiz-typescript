# Christmas Quiz – agreed plan

Status: approved 2026-12-05. Region `eu-west-2`. Repo `lordinalsh-max/xmas-quiz-typescript`.

## Architecture

```mermaid
flowchart LR
  subgraph Clients
    H[Host browser<br/>quizmaster only]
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
  MB[(S3 media bucket<br/>GIFs, song clips)]
  CF -- /media/* --> MB
  H -- presigned POST --> MB
  LQ -. signs uploads .-> MB
```

- REST: create/edit quiz, create game, join game, health, media upload URL. WebSocket: everything in-game.
- Media (Phase 8, ADR 0013): the host uploads GIFs/clips straight to a private S3 bucket with a
  presigned POST; CloudFront serves them same-origin at `/media/*`. A question stores only the
  key (`image: { key }`), so it can be multiple choice or free text with a picture.
- Timing is host-driven; server stores `deadline`; no server-side timers. Answers later than
  `deadline + 1.5s` are rejected. Scores use server receive time.
- Host passphrase hash in SSM (never committed); `createGame` returns a `hostToken`.
  `joinGame` returns `playerId` + `playerToken` (sessionStorage) so a player can reconnect.
- `packages/shared` holds zod schemas + message types used by both frontend and backend.
- Runtime `config.json` written to S3 at deploy → build once, deploy many.
- HTTP API stage throttling as cost guard.

### State machine

`LOBBY → ROUND_INTRO → QUESTION_READY → QUESTION_OPEN → QUESTION_CLOSED → ANSWER_REVEALED → SCOREBOARD → (next) … → FINISHED`.
`transition(state, command, { now, layout }): Result<GameState, TransitionError>` — pure.
Implemented in `apps/backend/src/domain/gameState.ts`. Question indexes are global across
rounds. In `QUESTION_READY` the quizmaster reads the question aloud; `openQuestion` then starts
the clock (ADR 0016). `next` within a round goes to `QUESTION_READY`; crossing into a new round goes
via `ROUND_INTRO`; `next` is also allowed from `ANSWER_REVEALED` (skip the scoreboard);
`revealAnswer` is allowed straight from `QUESTION_OPEN`; `endGame` works from any phase except
`FINISHED`.

### Scoring

Correct = `round(1 + 99 × (1 − elapsed/limit))` clamped 1..100, so 100 is instant and 1 is at the
time limit. Answers in the 1.5 s grace period after the deadline score 1 (Phase 11, ADR 0016).

Song questions (Phase 9, ADR 0014) mark title and artist separately: each right half is worth
half of that score, rounded. Marking returns a fraction (0, 0.5, 1); multiple choice
and free text are always 0 or 1, so their scores are unchanged.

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
| AP16 | List the media library                          |
| AP17 | Add, replace or remove a library entry          |

As built in Phase 3 (`apps/backend/src/data/keys.ts`; rationale in ADR 0001):

| Entity            | PK            | SK                            | Index / notes                                        |
| ----------------- | ------------- | ----------------------------- | ---------------------------------------------------- |
| Quiz              | `QUIZ#<id>`   | `QUIZ`                        | Whole quiz in one item. Sparse GSI `QuizList` (AP3)  |
| Join code         | `CODE#<code>` | `CODE`                        | Conditional put = uniqueness (AP4, AP5)              |
| Game meta         | `GAME#<id>`   | `META`                        | `state`, `version` (AP11), `playerCount` (≤ 40)      |
| Quiz snapshot     | `GAME#<id>`   | `SNAPSHOT`                    | Immutable; cached in warm Lambdas                    |
| Player            | `GAME#<id>`   | `PLAYER#<playerId>`           | `score` updated with `ADD` in the reveal transaction |
| Name lock         | `GAME#<id>`   | `NAME#<nameKey>`              | Conditional put = unique names (AP6)                 |
| Answer            | `GAME#<id>`   | `ANSWER#<qIdx:03>#<playerId>` | Conditional put = one answer each (AP12)             |
| Connection (game) | `GAME#<id>`   | `CONN#<connId>`               | Broadcast list (AP9)                                 |
| Connection lookup | `CONN#<id>`   | `CONN`                        | connectionId → game, strongly consistent (AP10)      |
| Library entry     | `LIBRARY`     | `ENTRY#<folder>#<name>`       | Normalised keys; Query lists all (AP16), put (AP17)  |

Changes from the original draft: the quiz is one item instead of one item per question (it is
always read and written whole); GSI1 is replaced by the dedicated sparse `QuizList` index;
the connection lookup is a main-table item instead of a GSI, because GSIs are eventually
consistent and clients send `sync` immediately after connecting.

TTL attribute `expiresAt` (epoch seconds): game, code, player, answer items expire 48 h after
creation; connections after 3 h (API Gateway's 2 h connection limit plus slack).

## WebSocket protocol

Client → server: `sync`, `ping`, `player.submitAnswer` (answer kinds `choice`, `text`, `song`), `host.command`.
Server → client: `game.state`, `lobby.playerJoined`, `round.started`, `question.ready`, `question.opened`, `answer.ack`,
`answers.progress`, `question.closed`, `answer.revealed`, `scoreboard.updated`,
`game.finished`, `pong`, `error`.
`$connect` can't send messages, so the client sends `sync` after `open`. While connected the
client sends `ping` every 60 s and replaces a socket that sends nothing back within 10 s
(Phase 7, ADR 0012); `docs/debugging-with-wireshark.md` shows both failures it prevents.

Questions are tailored by role: only the host is ever sent the prompt or a song clip. Players get
the question number in `question.ready`, then choices and any picture in `question.opened`.

`game.state` is sent per connection and is a complete snapshot for redrawing the screen after a
reconnect (added in Phase 5, after a browser test showed a phone that slept through a reveal
came back to an empty result): besides the public state it carries `reveal` (the correct
answer and, for a player, their own `correct`/`points`) and `yourAnswer` (this player already
answered the current question). The host's buttons come from `LEGAL_HOST_COMMANDS` in
`packages/shared`, which a backend test checks against the real state machine.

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
0008 Terraform environments · 0009 TypeScript 6 · 0010 promotion to prod · 0011 alarms and budget ·
0012 application heartbeat · 0013 media uploads · 0014 song questions · 0015 media library ·
0016 quizmaster-led questions.

## Phases

1. Repo setup, lint, Vitest/Jest config, CircleCI static + unit.
2. Pure game logic with full unit tests.
3. DynamoDB data layer + handlers + integration tests.
4. Terraform staging + CircleCI deploy. (Prereq: non-root admin via IAM Identity Center.)
5. React frontend + Jest/RTL; basic reconnect + `sync`.
6. Cypress e2e, prod, alarms, smoke tests.
7. Wireshark guide + heartbeat.
8. Media uploads; GIF/picture on any question ("which film is this?").
9. Song questions: clip plays on the host screen; title and artist marked separately.
10. Media library: bulk upload named files, choose them in the editor, build rounds from a folder.
11. Quizmaster-led questions: read aloud, then open answers; phones show only the question number; scores 1-100.
