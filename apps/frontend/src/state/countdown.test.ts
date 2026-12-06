import { describe, expect, it } from '@jest/globals';
import { fractionLeft, secondsLeft } from './countdown.ts';

describe('secondsLeft', () => {
  it('counts down to the deadline, rounding up', () => {
    expect(secondsLeft(20_000, 0, 0)).toBe(20);
    expect(secondsLeft(20_000, 19_001, 0)).toBe(1);
    expect(secondsLeft(20_000, 20_000, 0)).toBe(0);
  });

  it('never goes negative', () => {
    expect(secondsLeft(20_000, 99_000, 0)).toBe(0);
  });

  it('corrects for a phone clock that is wrong', () => {
    // Phone is 3 s behind the server: offset +3000 → 3 s less remaining.
    expect(secondsLeft(20_000, 0, 3_000)).toBe(17);
  });
});

describe('fractionLeft', () => {
  it('is 1 at the start, 0.5 halfway, 0 at the end, clamped', () => {
    expect(fractionLeft(20_000, 20, 0, 0)).toBe(1);
    expect(fractionLeft(20_000, 20, 10_000, 0)).toBe(0.5);
    expect(fractionLeft(20_000, 20, 30_000, 0)).toBe(0);
    expect(fractionLeft(20_000, 20, -5_000, 0)).toBe(1);
  });
});
