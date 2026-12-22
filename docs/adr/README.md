# Architecture Decision Records

Short records of significant decisions: context, options with pros/cons, the decision, and
its consequences. Each is under a page. Status is one of Proposed, Accepted, Superseded.

| #                                        | Decision                                  | Status   |
| ---------------------------------------- | ----------------------------------------- | -------- |
| [0001](0001-single-table-design.md)      | DynamoDB single-table design              | Accepted |
| [0002](0002-websocket-api-vs-polling.md) | WebSocket API vs polling                  | Accepted |
| [0003](0003-lambda-vs-containers.md)     | Lambda vs containers                      | Accepted |
| [0004](0004-two-test-runners.md)         | Vitest for backend, Jest for frontend     | Accepted |
| [0005](0005-oidc-for-ci.md)              | OIDC from CircleCI to AWS                 | Accepted |
| [0006](0006-host-driven-timing.md)       | Host-driven timing, no server-side timers | Accepted |
| [0007](0007-dynamodb-local-in-ci.md)     | DynamoDB Local in CI                      | Accepted |
| [0008](0008-terraform-environments.md)   | Terraform environment strategy            | Accepted |
| [0009](0009-typescript-6-not-7.md)       | Pin TypeScript 6.0 rather than 7.0        | Accepted |
| [0010](0010-promotion-to-prod.md)        | Promotion to prod: e2e, plan, approval    | Accepted |
| [0011](0011-alarms-and-budget.md)        | Alarms on prod only, plus a budget        | Accepted |
| [0012](0012-application-heartbeat.md)    | Application-level heartbeat from client   | Accepted |
| [0013](0013-media-uploads.md)            | Quiz media: own S3, served same-origin    | Accepted |
| [0014](0014-song-questions.md)           | Song questions: host audio, split marking | Accepted |
| [0015](0015-media-library.md)            | Media library: named index, opaque URLs   | Accepted |
| [0016](0016-quizmaster-led-questions.md) | Quizmaster reads out, then opens answers  | Accepted |
