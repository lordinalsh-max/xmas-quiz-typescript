/**
 * A Result is how the domain reports expected failures (an illegal move, a late answer)
 * without throwing. It is a *discriminated union*: the literal `ok` field tells the
 * compiler which branch you are in, so after `if (r.ok)` TypeScript knows `r.value` exists
 * and `r.error` does not. Exceptions stay reserved for genuinely unexpected faults.
 *
 * Python analogy: like returning `Ok(value) | Err(error)` dataclasses and pattern-matching
 * on them — except the type checker forces every caller to handle both cases.
 */
export type Result<T, E> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

/** Transforms the success value, passing failures through untouched. */
export function mapResult<T, U, E>(result: Result<T, E>, fn: (value: T) => U): Result<U, E> {
  return result.ok ? ok(fn(result.value)) : result;
}
