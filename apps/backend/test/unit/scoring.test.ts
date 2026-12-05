import { describe, expect, it } from 'vitest';
import { SCORING, podium, pointsFor, rankStandings } from '../../src/domain/scoring.ts';

describe('pointsFor', () => {
  const timeLimitMs = 20_000;

  it('gives nothing for a wrong answer, however fast', () => {
    expect(pointsFor({ correct: false, elapsedMs: 0, timeLimitMs })).toBe(0);
  });

  it.each([
    [0, 1500], // instant: base + full bonus
    [5_000, 1375], // 75% of time left
    [10_000, 1250], // halfway
    [19_999, 1000], // bonus rounds to 0
    [20_000, 1000], // exactly at the limit
    [21_000, 1000], // inside the grace period: no bonus, still correct
    [-500, 1500], // receive time before open (clock skew between Lambdas): clamp, don't exceed max
  ])('elapsed %ims → %i points', (elapsedMs, expected) => {
    expect(pointsFor({ correct: true, elapsedMs, timeLimitMs })).toBe(expected);
  });

  it('never exceeds the maximum', () => {
    for (let elapsedMs = -1000; elapsedMs <= 25_000; elapsedMs += 250) {
      const points = pointsFor({ correct: true, elapsedMs, timeLimitMs });
      expect(points).toBeGreaterThanOrEqual(SCORING.base);
      expect(points).toBeLessThanOrEqual(SCORING.base + SCORING.maxSpeedBonus);
    }
  });

  it('is monotonic: answering later never scores more', () => {
    let previous = Infinity;
    for (let elapsedMs = 0; elapsedMs <= timeLimitMs; elapsedMs += 100) {
      const points = pointsFor({ correct: true, elapsedMs, timeLimitMs });
      expect(points).toBeLessThanOrEqual(previous);
      previous = points;
    }
  });

  it('gives base points only when the time limit is zero (defensive)', () => {
    expect(pointsFor({ correct: true, elapsedMs: 0, timeLimitMs: 0 })).toBe(SCORING.base);
  });
});

describe('rankStandings', () => {
  it('returns an empty list for no players', () => {
    expect(rankStandings([])).toEqual([]);
  });

  it('sorts by score and uses competition ranking for ties', () => {
    const standings = rankStandings([
      { playerId: 'p1', name: 'Nan', score: 2000 },
      { playerId: 'p2', name: 'Dad', score: 3000 },
      { playerId: 'p3', name: 'Alex', score: 3000 },
      { playerId: 'p4', name: 'Sam', score: 500 },
    ]);
    expect(standings.map((s) => [s.name, s.rank])).toEqual([
      ['Alex', 1],
      ['Dad', 1],
      ['Nan', 3],
      ['Sam', 4],
    ]);
  });

  it('breaks name ties by id so the order is stable', () => {
    const standings = rankStandings([
      { playerId: 'b', name: 'Jo', score: 0 },
      { playerId: 'a', name: 'jo', score: 0 },
    ]);
    expect(standings.map((s) => s.playerId)).toEqual(['a', 'b']);
    expect(standings.map((s) => s.rank)).toEqual([1, 1]);
  });

  it('does not mutate its input', () => {
    const input = [
      { playerId: 'p1', name: 'B', score: 1 },
      { playerId: 'p2', name: 'A', score: 2 },
    ];
    const copy = structuredClone(input);
    rankStandings(input);
    expect(input).toEqual(copy);
  });
});

describe('podium', () => {
  it('includes everyone ranked in the top three, including ties', () => {
    const standings = rankStandings([
      { playerId: 'a', name: 'A', score: 10 },
      { playerId: 'b', name: 'B', score: 8 },
      { playerId: 'c', name: 'C', score: 5 },
      { playerId: 'd', name: 'D', score: 5 },
      { playerId: 'e', name: 'E', score: 1 },
    ]);
    expect(podium(standings).map((s) => s.name)).toEqual(['A', 'B', 'C', 'D']);
  });
});
