# 0012 – An application-level heartbeat from the client

- Status: Accepted
- Date: 2026-12-07

## Context

API Gateway closes a WebSocket after 10 minutes without traffic (not adjustable; ADR 0002), and
AWS doesn't document whether its own messages to the client count as traffic. A player who
answers and then waits through a long round can go quiet for that long. Separately, a phone that
switches from Wi-Fi to 4G can keep a half-open socket: it looks open, but nothing arrives and no
`close` event fires until the operating system gives up, often minutes later. The reconnect and
`sync` logic from Phase 5 only starts once a socket is known to be closed. Both failures are
visible in a packet capture (`docs/debugging-with-wireshark.md`).

## Options considered

| Option                                                              | Pros                                                                                               | Cons                                                                                                                                        |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Client sends `ping` every 60 s; no reply in 10 s → reconnect** | Prevents the idle timeout; detects dead sockets within 70 s; `ping`/`pong` already in the protocol | One Lambda invocation, DynamoDB read and two messages per phone per minute                                                                  |
| B. WebSocket protocol pings (opcode 9)                              | No Lambda cost                                                                                     | Browsers give JavaScript no way to send them; API Gateway doesn't send them on our behalf                                                   |
| C. Server pushes a keep-alive to every connection                   | Client stays simple                                                                                | Needs a scheduler (EventBridge) running even with no game; may not reset the idle timer; can't spot a half-open socket from the client side |
| D. Rely on reconnect only                                           | Nothing to build                                                                                   | A quiet player is disconnected every 10 minutes; a half-open phone stays stale until it next tries to send                                  |

## Decision

**Option A**, in `ReconnectingConnection`: while open, send `{"type":"ping"}` every 60 seconds.
After each ping, any server message (not only `pong`) within 10 seconds counts as proof of life.
Otherwise the socket is abandoned (its late `close` event ignored) and the client reconnects with
the shortest backoff, sending `sync` as usual. When the page becomes visible again, the client
pings immediately, so a phone that slept through a network change recovers within 10 seconds of
being looked at.

## Consequences

- No more idle disconnects; the 2-hour connection limit still ends every connection, and the
  normal reconnect handles it.
- About one ping per phone per minute: roughly 2,700 for 15 phones over three hours, an
  estimated fraction of a cent per evening.
- 60 seconds leaves a wide margin under the 10-minute timeout even when a background tab's
  timers are throttled to once a minute.
- The intervals are constants (`HEARTBEAT_INTERVAL_MS`, `HEARTBEAT_TIMEOUT_MS`) covered by unit
  tests with fake timers; the local server's `WS_IDLE_TIMEOUT_MS` reproduces the fault.
