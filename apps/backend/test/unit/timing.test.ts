import { describe, expect, it } from 'vitest';
import {
  ANSWER_GRACE_MS,
  deadlineFor,
  isWithinDeadline,
  remainingMs,
} from '../../src/domain/timing.ts';

describe('timing', () => {
  const openedAt = 1_000_000;

  it('computes the deadline from the time limit', () => {
    expect(deadlineFor(openedAt, 20)).toBe(1_020_000);
  });

  it('accepts answers up to and including deadline + grace', () => {
    const deadline = deadlineFor(openedAt, 20);
    expect(isWithinDeadline(deadline, deadline)).toBe(true);
    expect(isWithinDeadline(deadline + ANSWER_GRACE_MS, deadline)).toBe(true);
    expect(isWithinDeadline(deadline + ANSWER_GRACE_MS + 1, deadline)).toBe(false);
  });

  it('supports a custom grace period', () => {
    expect(isWithinDeadline(1001, 1000, 0)).toBe(false);
  });

  it('reports remaining time, never negative', () => {
    expect(remainingMs(1_020_000, 1_015_000)).toBe(5_000);
    expect(remainingMs(1_020_000, 1_030_000)).toBe(0);
  });
});
