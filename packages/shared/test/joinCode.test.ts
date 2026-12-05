import { describe, expect, it } from 'vitest';
import {
  JOIN_CODE_ALPHABET,
  JOIN_CODE_LENGTH,
  JoinCodeSchema,
  generateJoinCode,
} from '../src/joinCode.ts';

describe('JoinCodeSchema', () => {
  it('normalises case and whitespace', () => {
    expect(JoinCodeSchema.parse(' ac d e f ')).toBe('ACDEF');
  });

  it.each(['ABCD', 'ACDEFG', 'AC0EF', 'ACOEF', 'AC1EF', ''])('rejects %j', (input) => {
    expect(JoinCodeSchema.safeParse(input).success).toBe(false);
  });
});

describe('generateJoinCode', () => {
  it('uses the injected random source', () => {
    expect(generateJoinCode(() => 0)).toBe('A'.repeat(JOIN_CODE_LENGTH));
  });

  it('always produces a code the schema accepts', () => {
    for (let n = 0; n < JOIN_CODE_ALPHABET.length; n += 1) {
      const code = generateJoinCode(() => n);
      expect(JoinCodeSchema.parse(code)).toBe(code);
    }
  });
});
