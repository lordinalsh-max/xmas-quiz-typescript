import type { Standing } from '@xmas-quiz/shared';

export const SCORING = {
  /** Points for answering correctly the instant answers open... */
  max: 100,
  /** ...falling linearly to this at the time limit. */
  min: 1,
  podiumPlaces: 3,
} as const;

export interface PointsInput {
  /** Share of the question earned, 0..1: 1 when right, 0.5 for half a song, 0 when wrong. */
  readonly fraction: number;
  /** Server receive time minus question open time. Never taken from the client's clock. */
  readonly elapsedMs: number;
  readonly timeLimitMs: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * A correct answer scores 100 if instant, falling in a straight line to 1 at the time limit:
 *   points = round(1 + 99 × (1 − elapsed / limit)), clamped to 1..100.
 * Answers accepted during the grace period after the deadline still score 1.
 * A partly right answer (half a song) earns that share of the total, rounded.
 */
export function pointsFor({ fraction, elapsedMs, timeLimitMs }: PointsInput): number {
  const share = clamp(fraction, 0, 1);
  if (share === 0) return 0;
  const fractionRemaining = timeLimitMs > 0 ? clamp(1 - elapsedMs / timeLimitMs, 0, 1) : 0;
  return Math.round(share * (SCORING.min + (SCORING.max - SCORING.min) * fractionRemaining));
}

export interface ScoredPlayer {
  readonly playerId: string;
  readonly name: string;
  readonly score: number;
}

/**
 * Sorts by score (highest first), then name, then id for a stable order, and assigns
 * competition ranks: two players on 3000 are both 1st, and the next player is 3rd.
 */
export function rankStandings(players: readonly ScoredPlayer[]): Standing[] {
  const sorted = [...players].sort(
    (a, b) =>
      b.score - a.score ||
      a.name.localeCompare(b.name, 'en-GB', { sensitivity: 'base' }) ||
      a.playerId.localeCompare(b.playerId),
  );

  const standings: Standing[] = [];
  sorted.forEach((player, index) => {
    const previous = standings[index - 1];
    const rank = previous?.score === player.score ? previous.rank : index + 1;
    standings.push({ playerId: player.playerId, name: player.name, score: player.score, rank });
  });
  return standings;
}

/** Everyone ranked 1st–3rd. Ties can put more than three people on the podium — that's fine. */
export function podium(standings: readonly Standing[]): Standing[] {
  return standings.filter((s) => s.rank <= SCORING.podiumPlaces);
}
