# 0002 – API Gateway WebSocket API for live updates, not polling

- Status: Accepted
- Date: 2026-12-05

## Context

When the host reveals a question, every phone should show it within a second, without anyone
refreshing. About 15 players, a game lasting an hour or two, a few games a year. Nothing may
run continuously, and cost should stay within the free tier.

## Options considered

| Option                                               | Pros                                                                                                                           | Cons                                                                                                                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. API Gateway WebSocket API + Lambda**            | Server pushes instantly; pay per message and connection-minute only; fully serverless; Lambda only runs when something happens | Connection bookkeeping in DynamoDB; 10-minute idle timeout and 2-hour connection limit need heartbeats/reconnects; harder to debug than HTTP   |
| B. Short polling (`GET /games/{id}` every 1–2 s)     | Simplest possible; plain HTTP; easy to cache and debug                                                                         | Latency up to the poll interval; 15 phones × 1 req/s × 2 h ≈ 108k requests and Lambda invocations per game, almost all returning "nothing new" |
| C. Long polling / Server-Sent Events via Lambda      | Push-like latency over HTTP                                                                                                    | Lambda is billed while waiting and capped at 15 min; SSE over API Gateway needs response streaming workarounds                                 |
| D. Managed pub/sub (AppSync subscriptions, IoT Core) | Fan-out handled for us                                                                                                         | Another service and auth model to learn; less control; not the stack this project targets                                                      |

## Decision

**Option A.** Clients connect to the WebSocket API with credentials in the query string
(browsers can't set headers on a WebSocket handshake). Three routes map to three Lambdas:
`$connect` authenticates and stores the connection, `$disconnect` removes it, `$default`
handles every message. Messages are a discriminated union validated with zod. The server
fans out with `PostToConnection`, treating `410 Gone` as "clean up this connection".

## Consequences

- Phones that sleep or switch networks drop their socket. Clients must reconnect and send
  `sync` to get a full `game.state` snapshot; the server never assumes delivery.
- API Gateway closes idle connections after 10 minutes and all connections after 2 hours,
  so the client needs a heartbeat and automatic reconnect (built in Phase 7: ADR 0012 and
  `docs/debugging-with-wireshark.md`).
- `$disconnect` is best effort, so connection items also carry a TTL.
- REST stays for request/response operations (create quiz, create game, join), which are
  easier to validate, test and retry over HTTP.
