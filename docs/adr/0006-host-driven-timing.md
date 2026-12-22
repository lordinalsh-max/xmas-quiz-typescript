# 0006 – Host-driven timing with a stored deadline, no server-side timers

- Status: Accepted
- Date: 2026-12-05
- Changed by: [0016](0016-quizmaster-led-questions.md) (scores now run from 100 to 1, with no separate base and bonus)

## Context

Each question has a time limit, and players get a speed bonus. Something has to decide when
time is up. The backend is Lambda, which only runs while handling a request: there is no
long-lived process to "wake up" when a timer fires. Requirements: nothing running all the
time, fair scoring, and a host who controls the pace (families talk, argue and refill drinks).

## Options considered

| Option                                                      | Pros                                                                               | Cons                                                                                                        |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **A. Store `deadline`; reject late answers; host advances** | No extra services; pure, testable timing logic; host keeps control; zero idle cost | Question doesn't "close itself" at the deadline — clients show the countdown, the host presses Reveal       |
| B. EventBridge Scheduler / Step Functions wait per question | Server closes the question exactly on time and could auto-reveal                   | Extra infrastructure, IAM and cost per question; a second source of truth for state; harder to test locally |
| C. Lambda that `sleep`s until the deadline                  | Simple to write                                                                    | Pays for idle compute; Lambda's 15-minute limit; a crash loses the timer                                    |
| D. Trust the client's countdown                             | Trivial                                                                            | Anyone can change their phone's clock or send answers late; clocks on phones differ by seconds              |

## Decision

**Option A.** When a question opens, the state machine records `openedAt` and
`deadline = openedAt + limit` using the **server's** clock (the request time API Gateway
stamps on the frame). An answer is accepted only while the phase is `QUESTION_OPEN` and it
arrives by `deadline + 1.5 s` grace. The speed bonus uses `receivedAt − openedAt`, both
server times. Clients receive `deadline` and `serverNow` and correct for their own clock
offset when drawing the countdown.

## Consequences

- All timing functions take `now` as a parameter, so unit tests are deterministic with no
  fake timers (`apps/backend/src/domain/timing.ts`).
- The grace period means a player on slow Wi-Fi who taps at 0.2 s left still scores; answers
  in the grace window get the base points but no speed bonus.
- If the host walks away, the question stays "open" but late answers are rejected, so scores
  stay fair. An optional "auto-reveal when everyone has answered" can be added later
  without changing this design.
- Different Lambda invocations may have slightly different clocks; scoring clamps negative
  elapsed times rather than awarding more than the maximum.
