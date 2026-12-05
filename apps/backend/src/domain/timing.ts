/**
 * All timing is server-authoritative and pure: callers pass `now` in, so these functions are
 * deterministic in tests (no fake timers needed). See ADR 0006 — there is no server-side timer;
 * the stored `deadline` is the only clock that matters.
 */

/** Network latency allowance: an answer sent just before the deadline still counts. */
export const ANSWER_GRACE_MS = 1_500;

export function deadlineFor(openedAt: number, timeLimitSeconds: number): number {
  return openedAt + timeLimitSeconds * 1_000;
}

export function isWithinDeadline(
  receivedAt: number,
  deadline: number,
  graceMs: number = ANSWER_GRACE_MS,
): boolean {
  return receivedAt <= deadline + graceMs;
}

/** Milliseconds left on the clock, never negative. Used for the host screen and logs. */
export function remainingMs(deadline: number, now: number): number {
  return Math.max(0, deadline - now);
}
