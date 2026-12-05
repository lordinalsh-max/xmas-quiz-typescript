import { z } from 'zod';

/**
 * Join codes avoid characters that are easy to confuse when read aloud or
 * typed on a phone. For each confusable group (0/O, 1/I/L, 5/S, 8/B) at most one member is
 * kept: 0, O, 1, I, L, S, 8 and B are all excluded.
 * 5 characters from 28 symbols ≈ 17 million codes — plenty for a family app,
 * and uniqueness is enforced by a conditional write anyway (see docs/plan.md, AP4).
 */
export const JOIN_CODE_ALPHABET = 'ACDEFGHJKMNPQRTUVWXYZ2345679' as const;
export const JOIN_CODE_LENGTH = 5;

const JOIN_CODE_PATTERN = new RegExp(`^[${JOIN_CODE_ALPHABET}]{${JOIN_CODE_LENGTH}}$`);

/**
 * Accepts what a person might type ("  abc d e ") and normalises it before validating.
 * `z.infer<typeof JoinCodeSchema>` is `string` — the type is derived from the schema,
 * so there is one source of truth (like a pydantic model).
 */
export const JoinCodeSchema = z
  .string()
  .transform((raw) => raw.replace(/\s+/g, '').toUpperCase())
  .pipe(z.string().regex(JOIN_CODE_PATTERN, 'That code does not look right'));

export type JoinCode = z.infer<typeof JoinCodeSchema>;

/** Generates a join code from an injected random source so tests are deterministic. */
export function generateJoinCode(randomInt: (maxExclusive: number) => number): JoinCode {
  let code = '';
  for (let i = 0; i < JOIN_CODE_LENGTH; i += 1) {
    code += JOIN_CODE_ALPHABET.charAt(randomInt(JOIN_CODE_ALPHABET.length));
  }
  return code;
}
