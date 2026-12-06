/**
 * Seconds left until `deadline` (server time), using this device's clock corrected by the
 * offset measured when the server last told us its time. Rounded up, never negative: "1" is
 * shown until the very end, then "0".
 */
export function secondsLeft(deadline: number, localNow: number, clockOffsetMs: number): number {
  const serverNow = localNow + clockOffsetMs;
  return Math.max(0, Math.ceil((deadline - serverNow) / 1000));
}

/** 0..1 of the time limit remaining, for a progress bar. */
export function fractionLeft(
  deadline: number,
  timeLimitSeconds: number,
  localNow: number,
  clockOffsetMs: number,
): number {
  const remainingMs = deadline - (localNow + clockOffsetMs);
  return Math.min(1, Math.max(0, remainingMs / (timeLimitSeconds * 1000)));
}
