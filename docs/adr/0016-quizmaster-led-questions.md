# 0016 – Quizmaster-led questions: read aloud first, then open answers

- Status: Accepted
- Date: 2026-12-22

## Context

A test game showed the app doing the quizmaster's job. Opening a question put its text on every
phone and started the clock at once, so players read ahead and the quizmaster had nothing to do.
The quizmaster should read the question aloud, then let people answer. Scores of 1000-1500 also
made speed matter little: the slowest right answer earned two thirds of the fastest.

## Options considered

**Separating reading from answering**

| Option                                             | Pros                                                                 | Cons                                                         |
| -------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------ |
| **A. New `QUESTION_READY` phase and host command** | Server enforces it; survives reconnects; clock starts when it should | One more click per question; one more phase                  |
| B. Host screen shows the question before opening   | No protocol change                                                   | State lives in one browser tab; phones can't show the number |

**Hiding the question on phones**

| Option                             | Pros                                        | Cons                                                      |
| ---------------------------------- | ------------------------------------------- | --------------------------------------------------------- |
| **A. Server never sends the text** | Can't be found in the phone's browser tools | Host and players receive different versions of a question |
| B. Phones receive it but hide it   | One version of a question                   | A curious player with dev tools can read ahead            |

## Decision

`showQuestion` (or `next` within a round) enters `QUESTION_READY`. The host receives the full
question to read out; players receive only its number. `openQuestion` then enters
`QUESTION_OPEN`, stamping `openedAt` and `deadline`, so reading time costs nobody points.

`toHostQuestion` and `toPlayerQuestion` (`apps/backend/src/domain/quizNavigation.ts`) build the
two versions. Players never receive `prompt` or a song's clip URL. Choices and pictures are
needed to answer, so players get them when answers open.

A correct answer scores `round(1 + 99 × (1 − elapsed / limit))`: 100 if instant, 1 at the time
limit or in the grace period. Half a song earns half of that, rounded. Wrong answers score 0.

## Consequences

- The host screen is now private to the quizmaster. Showing it on a TV gives the questions away.
  A separate TV view would need its own connection role.
- The quizmaster reads out the join code or shares the link, and song clips play from their
  device, so it needs a decent speaker.
- Replaces the scoring in ADR 0006 and ADR 0014. Their timing and marking rules still apply.
- Shorter time limits make each second worth more: with 20 s, about 5 points a second.
- Tabs left open across the deployment must be refreshed to understand the new phase.
