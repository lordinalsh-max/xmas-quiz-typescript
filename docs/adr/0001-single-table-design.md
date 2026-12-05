# 0001 – DynamoDB single-table design

- Status: Accepted
- Date: 2026-12-05

## Context

The app stores quizzes, games, join codes, players, answers and WebSocket connections. The
hot path is a broadcast: every host action reads all of a game's connections and often its
players. DynamoDB has no joins, so data that is read together should live together. The
access patterns were written down first (`docs/plan.md`, AP1–AP15) and the keys derived from
them.

## Options considered

| Option                                           | Pros                                                                                                                                                                           | Cons                                                                                                                |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| **A. Single table, game data in one partition**  | Everything about a game is one `Query` on `PK = GAME#id`; transactions span entity types (join = count + name lock + player); one table to provision, back up and grant IAM on | Keys are less self-explanatory; needs discipline (all keys built in `data/keys.ts`); ad-hoc analytics is harder     |
| B. Table per entity (quizzes, games, players, …) | Familiar, relational-looking; simple keys                                                                                                                                      | Broadcast needs several round trips; more IAM and Terraform; transactions across tables still possible but clumsier |
| C. Relational database (Aurora Serverless)       | Joins, ad-hoc SQL                                                                                                                                                              | Always-on minimum cost or cold starts, VPC networking for Lambda; overkill for ~15 players                          |

## Decision

**Option A**, with two refinements from AWS's DynamoDB guidance:

1. **Dedicated GSIs, not overloaded ones.** The only index, `QuizList`, is sparse (only quiz
   items carry its keys) and projects just the summary fields. Overloading one GSI for many
   patterns was a workaround for old per-index capacity limits that on-demand mode removes.
2. **No GSI on the real-time path.** GSIs are eventually consistent, and a client sends `sync`
   immediately after connecting. Connection lookup is therefore a main-table item
   (`PK = CONN#id`), written in the same transaction as the game-partition copy and read with
   a strongly consistent `GetItem`.

Invariants are enforced by the database, not check-then-write code: unique join codes and
names (conditional puts), at most one answer per question (conditional put), the 40-player
cap and lost-update protection (condition on `playerCount` / `version`), and scoring exactly
once (the reveal is one transaction guarded by the version).

## Consequences

- One partition per game: fine at this scale (well below per-partition throughput limits).
- The reveal transaction holds 1 + 2N items; `TransactWriteItems` allows 100 items, 4 MB and
  a single Region, so games are capped at 40 players.
- TTL (`expiresAt`, epoch seconds) removes games after 48 h and stale connections after 3 h;
  deletion can lag, so nothing relies on TTL for correctness.
- Every item read is validated with zod (`data/items.ts`), turning the SDK's `any` into
  checked types at the boundary.
