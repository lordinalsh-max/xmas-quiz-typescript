import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import type { Clock, IdSource } from '../ports.ts';

export const systemClock: Clock = { now: () => Date.now() };

/** Cryptographically secure randomness from Node's crypto module (not Math.random). */
export const cryptoIds: IdSource = {
  uuid: () => randomUUID(),
  secretToken: () => randomBytes(32).toString('base64url'),
  randomInt: (maxExclusive) => randomInt(maxExclusive),
};
