import { z } from 'zod';
import { graphemes } from './text.ts';

export const PLAYER_NAME_MAX = 20;
/** Hard cap on UTF-16 length, so one "character" stacked with 500 accents can't sneak through. */
const PLAYER_NAME_MAX_CODE_UNITS = 80;

/**
 * Player display names: trimmed, inner whitespace collapsed, 1–20 visible characters, no
 * control characters. Emoji are allowed (Grandad 🎅 is a valid name).
 */
export const PlayerNameSchema = z
  .string()
  .transform((raw) => raw.normalize('NFC').trim().replace(/\s+/g, ' '))
  .pipe(
    z
      .string()
      .min(1, 'Please enter your name')
      .max(PLAYER_NAME_MAX_CODE_UNITS, `Names can be at most ${PLAYER_NAME_MAX} characters`)
      .refine((name) => graphemes(name).length <= PLAYER_NAME_MAX, {
        error: `Names can be at most ${PLAYER_NAME_MAX} characters`,
      })
      .refine((name) => !/\p{Cc}/u.test(name), { error: 'Name contains invalid characters' }),
  );

/**
 * The key used to stop two players taking the "same" name in one game
 * ("Nan", "nan" and "NAN" collide). Stored as the `NAME#<key>` item.
 */
export function playerNameKey(name: string): string {
  return name.normalize('NFKC').toLocaleLowerCase('en-GB');
}
