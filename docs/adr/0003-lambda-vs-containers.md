# 0003 – AWS Lambda for the backend, not containers

- Status: Accepted
- Date: 2026-12-05

## Context

The backend handles short request/response calls and WebSocket messages for ~15 people, a
few evenings a year. Between games there is zero traffic. Requirements: nothing running all
the time, ideally free-tier cost, and a stack that is itself the learning goal (TypeScript on
Lambda).

## Options considered

| Option                                      | Pros                                                                                                                                          | Cons                                                                                                                                       |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **A. Lambda (one function per handler)**    | Scales to zero: no cost when idle; native API Gateway integration (HTTP and WebSocket); per-function IAM roles; no servers or images to patch | Cold starts (a few hundred ms); 15-minute and payload limits; local emulation needs care (solved with ports and adapters + DynamoDB Local) |
| B. ECS Fargate service                      | Long-lived process: could hold WebSockets itself; familiar Express-style code                                                                 | Pays every hour it runs (plus an ALB, ~£15+/month); needs a VPC, image builds, patching; over-provisioned for 15 users                     |
| C. App Runner / container on Lambda         | Container packaging with some scale-to-zero                                                                                                   | App Runner can't scale to zero for WebSockets and is being de-emphasised; container images add build complexity for no gain here           |
| D. One "Lambdalith" function for all routes | Fewer functions; shared warm container                                                                                                        | One IAM role with every permission; one log stream for everything; less to learn about API Gateway routing                                 |

## Decision

**Option A**: seven small functions (`health`, `quiz-api`, `create-game`, `join-game`,
`ws-connect`, `ws-disconnect`, `ws-message`) on `nodejs26.x`, **arm64** (Graviton, ~20%
cheaper per GB-second), 256 MB. Each is bundled by esbuild into one ESM file that includes
the AWS SDK, so the SDK version is the one in `package-lock.json`. Each has its own IAM role
with only the permissions it uses, inside a permissions boundary.

## Consequences

- Business logic lives in framework-free modules; handlers are thin adapters, so swapping to
  containers later would mean writing a new adapter, not rewriting the app.
- Cold starts are mitigated by small bundles, lazy client construction and arm64; at family
  scale they are a fraction of a second at the start of a game and then gone.
- API Gateway, not our code, holds the WebSocket connections — Lambda stays stateless and all
  shared state lives in DynamoDB.
