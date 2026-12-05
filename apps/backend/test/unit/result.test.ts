import { describe, expect, it } from 'vitest';
import { err, mapResult, ok, type Result } from '../../src/domain/result.ts';

describe('Result', () => {
  it('narrows on the ok discriminant', () => {
    const r: Result<number, string> = ok(2);
    if (!r.ok) throw new Error('expected ok');
    expect(r.value).toBe(2);
  });

  it('maps success values', () => {
    expect(mapResult(ok(2), (n) => n * 10)).toEqual(ok(20));
  });

  it('passes errors through mapResult untouched', () => {
    const failed: Result<number, string> = err('nope');
    expect(mapResult(failed, (n) => n * 10)).toEqual(err('nope'));
  });
});
