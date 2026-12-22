# 0014 – Song questions: clip on the host screen, title and artist marked separately

- Status: Accepted
- Date: 2026-12-14
- Changed by: [0016](0016-quizmaster-led-questions.md) (new scores; phones no longer get the clip URL; the host screen is private)

## Context

"Name that tune" needs a clip to play and a way to answer it. Players sit in one room with the
host's TV or laptop; every phone is a separate device with its own speaker, volume and
autoplay rules. Families often know a song's artist but not its title, or the reverse.

## Options considered

**Where the clip plays**

| Option                  | Pros                                                        | Cons                                                                                          |
| ----------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| **A. Host screen only** | One speaker, everyone hears the same thing at the same time | Players far from the TV hear it less well                                                     |
| B. Every phone          | Each player controls volume                                 | 15 phones out of sync; mobile autoplay blocks it until a tap; silent-mode phones hear nothing |

**How it's answered**

| Option                                 | Pros                                     | Cons                                                                |
| -------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------- |
| **A. Two boxes, half the points each** | Rewards partial knowledge; clear marking | New answer payload; scoring takes a fraction instead of right/wrong |
| B. One free-text box (title only)      | Reuses free text unchanged               | Ignores the artist, the part people often know                      |

## Decision

A new question kind `song` (`packages/shared/src/quiz.ts`) holds an uploaded audio clip
(ADR 0013), accepted titles and accepted artists. The host screen plays the clip when the
question opens (the host's "Show the question" click counts as permission to autoplay),
pauses it when answers close, plays it again at the reveal, and always shows a Play button
in case the browser blocks it. Phones get the clip URL in the public question but don't play it.

Players send `{ kind: 'song', title, artist }`; at least one must be filled in. Each half is
matched with the existing free-text rules. `markAnswer` returns a fraction (0, 0.5 or 1) and
`pointsFor` awards that share of base plus speed bonus, rounded. Multiple choice and free text
are 0 or 1, so their scores are unchanged. `correct` means fully right; a half-right answer
has `correct: false` but scores points, and players see which halves were right.

The halves are not stored. A reconnecting phone's result is rebuilt from its stored answer by
the same pure `markAnswer`, so the DynamoDB items are unchanged.

## Consequences

- Clips should be trimmed before uploading (a 10 MB limit; ~20-30 s is plenty). Trimming in
  the app or a start offset could come later.
- A quiz with song questions needs the host's sound on: worth a check before guests arrive.
